import type { WorkerPool } from "./worker-pool";

type Args = {path:string;options:Record<string,unknown>};
type Pending = {args:Args; resolve:(value:any)=>void;reject:(error:Error)=>void};
type Group = {owner:string;limit:number;items:Pending[];timer:ReturnType<typeof setTimeout>};

/** Coalesce independent reads into bounded batches on one GPU session; cancellation is per job. */
export class Wd14Batcher {
  private groups=new Map<string,Group>();
  constructor(private pool:WorkerPool){}
  call<T>(owner:string,args:Args,limit:number):Promise<T>{
    if(limit<=1)return this.pool.call<T>(owner,"wd14",args);
    const key=JSON.stringify([owner,args.options.model,args.options.device]);
    return new Promise((resolve,reject)=>{
      let group=this.groups.get(key);
      if(!group){group={owner,limit,items:[],timer:setTimeout(()=>this.flush(key),20)};this.groups.set(key,group)}
      group.items.push({args,resolve,reject});
      if(group.items.length>=limit)this.flush(key);
    });
  }
  private flush(key:string){
    const group=this.groups.get(key);if(!group)return;
    this.groups.delete(key);clearTimeout(group.timer);
    const {owner,items}=group;
    // Single image needs no batch envelope; queue reuse still keeps the model resident.
    if(items.length===1){const item=items[0];void this.pool.call(owner,"wd14",item.args).then(item.resolve,item.reject);return}
    void this.pool.call<Array<{result:unknown}|{error:string}>>(owner,"wd14-batch",{requests:items.map(i=>i.args)},180000*items.length).then(results=>{
      if(!Array.isArray(results)||results.length!==items.length)throw Error("WD14 batch response mismatch");
      results.forEach((r,i)=>"error" in r?items[i].reject(Error(r.error)):items[i].resolve(r.result));
    }).catch(error=>items.forEach(i=>i.reject(error)));
  }
  cancel(owner:string,reason:string){
    for(const [key,group] of this.groups)if(group.owner===owner){this.groups.delete(key);clearTimeout(group.timer);group.items.forEach(i=>i.reject(Error(reason)))}
    this.pool.cancel(owner,reason);
  }
  stop(reason:string){for(const owner of new Set([...this.groups.values()].map(g=>g.owner)))this.cancel(owner,reason);this.pool.stop(reason)}
}

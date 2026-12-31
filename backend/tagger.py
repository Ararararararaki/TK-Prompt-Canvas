"""Independent WD14 worker; preprocessing adapted from MIT pythongosssss.
Copyright (c) 2024 pythongosssss. Full notice: THIRD-PARTY-NOTICES.md.
Only this worker imports ONNX Runtime; stopping it releases model allocations.
"""
from __future__ import annotations
import csv, json, os, sys, time
from pathlib import Path


def models(directories):
    result=[]
    for directory in directories:
        p=Path(directory).expanduser()
        for model in sorted(p.glob('*.onnx')):
            labels=model.with_suffix('.csv')
            if labels.is_file():
                result.append({'id':str(model.resolve()),'name':model.stem,'bytes':model.stat().st_size,'labels':str(labels.resolve())})
    return list({m['id']:m for m in result}.values())


# Reuse the Dataset Studio CUDA layer without copying the model/runtime or importing its app.
# The CUDA 12/cuDNN 9 layer must match Canvas' embedded Python 3.12/ORT build.
_cuda_dll_dirs=[]
_runtime_prepared=False
_runtime_error=''
_runtime_root=None
_required_cuda=('cublas64_12.dll','cublasLt64_12.dll','cudart64_12.dll','cufft64_11.dll','cudnn64_9.dll')


def _runtime_candidates(explicit=None):
    if explicit:
        yield Path(explicit).expanduser()
    if os.environ.get('TK_WD14_GPU_RUNTIME'):
        yield Path(os.environ['TK_WD14_GPU_RUNTIME']).expanduser()
    python_root=Path(sys.executable).resolve().parent
    yield python_root/'wd14-gpu'
    # Dataset Studio may be installed next to Canvas or in its existing development directory.
    # Local on-demand discovery uses known paths only, never recursive drive scans.
    for parent in python_root.parents:
        yield parent/'TK-Dataset-Studio'/'runtime'/'wd14-gpu'
    if sys.platform=='win32':
        for drive in ('C:','D:','E:','F:'):
            base=Path(drive+'/')
            yield base/'claude program'/'TK-Dataset-Studio'/'runtime'/'wd14-gpu'
            yield base/'TK-Dataset-Studio'/'runtime'/'wd14-gpu'


def prepare_runtime(explicit=None):
    global _runtime_prepared,_runtime_error,_runtime_root
    if _runtime_prepared:return
    _runtime_prepared=True
    if 'onnxruntime' in sys.modules:return
    if sys.platform!='win32':return
    seen=set()
    for root in _runtime_candidates(explicit):
        try:
            root=root.resolve()
            if root in seen:continue
            seen.add(root)
            capi=root/'onnxruntime'/'capi'
            if not (capi/'onnxruntime_providers_cuda.dll').is_file():
                continue
            dlls=root/'cuda'
            missing=[name for name in _required_cuda if not (dlls/name).is_file()]
            if missing:
                _runtime_error='CUDA 运行库缺失：'+', '.join(missing)
                continue
            # Windows DLL directory handles must remain alive while the worker uses ORT.
            _cuda_dll_dirs.append(os.add_dll_directory(str(dlls)))
            _cuda_dll_dirs.append(os.add_dll_directory(str(capi)))
            os.environ['PATH']=str(dlls)+os.pathsep+str(capi)+os.pathsep+os.environ.get('PATH','')
            sys.path.insert(0,str(root))
            _runtime_root=root;_runtime_error=''
            return
        except OSError as e:
            _runtime_error='CUDA 运行库无法加载：'+str(e)


def providers(explicit=None):
    prepare_runtime(explicit)
    import onnxruntime as ort
    return ort.get_available_providers()


def _session(options,cache):
    prepare_runtime(options.get('cuda_runtime'))
    import onnxruntime as ort
    model=Path(options['model']).resolve()
    requested=options.get('device','cpu')
    if requested not in ('auto','cuda','cpu'):raise ValueError('WD14 设备只能是 auto、cuda 或 cpu')
    labels=model.with_suffix('.csv')
    if not model.is_file() or not labels.is_file():raise ValueError('请选择完整的 WD14 / PixAI ONNX + CSV 模型')
    gpu_limit=options.get('gpu_mem_limit_mb')
    if gpu_limit is not None and (not isinstance(gpu_limit,int) or isinstance(gpu_limit,bool) or not 256<=gpu_limit<=32768):
        raise ValueError('GPU 内存限额必须在 256–32768 MiB')
    key=(str(model),model.stat().st_mtime_ns,labels.stat().st_mtime_ns,requested,gpu_limit)
    if cache.get('key')==key:return cache
    # Drop the previous session BEFORE loading a new one (especially GPU).
    cache.clear()
    fallback=''
    available=ort.get_available_providers()
    def create(use_cuda):
        opts=ort.SessionOptions()
        opts.intra_op_num_threads=min(4,os.cpu_count() or 1)
        opts.inter_op_num_threads=1
        opts.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        selected=['CPUExecutionProvider']
        if use_cuda:
            provider_options={'arena_extend_strategy':'kSameAsRequested','cudnn_conv_algo_search':'HEURISTIC','do_copy_in_default_stream':'1'}
            if gpu_limit is not None:provider_options['gpu_mem_limit']=str(gpu_limit*1024*1024)
            selected=[('CUDAExecutionProvider',provider_options),'CPUExecutionProvider']
        session=ort.InferenceSession(str(model),sess_options=opts,providers=selected,enable_fallback=False)
        if use_cuda and session.get_providers()[0]!='CUDAExecutionProvider':
            raise ValueError('CUDA 初始化失败：运行时实际未启用 CUDAExecutionProvider')
        # Python ORT normally retries with CPU after an EP failure. Never conceal that behavior.
        session.disable_fallback()
        return session
    if requested!='cpu':
        if 'CUDAExecutionProvider' not in available:
            reason=_runtime_error or '未找到可用的 ONNX Runtime CUDA provider'
            if requested=='cuda':raise ValueError(reason+'；请安装/连接 CUDA 运行时或改用 CPU')
            fallback=reason+'，自动改用 CPU'
            session=create(False)
        else:
            try:session=create(True)
            except Exception as e:
                reason='CUDA 初始化失败：'+str(e)[:300]
                # A GPU is present but initialization failed. Reloading a large model on CPU
                # would risk exhausting RAM and conceal the device/resource issue.
                raise ValueError(reason+'；未自动改用 CPU。可释放显存后重试，或明确选择 CPU。') from None
    else:session=create(False)
    with labels.open(encoding='utf-8-sig',newline='') as f:
        rows=[(r['name'],r['category']) for r in csv.DictReader(f)]
    info=session.get_inputs()[0];shape=info.shape
    pixai=len(shape)==4 and shape[1]==3 and shape[2]==shape[3]==1008
    if pixai and len(rows)!=30877:raise ValueError('PixAI 1.0 需要配套的 30,877 条 CSV 标签')
    if not pixai and (len(shape)!=4 or shape[3]!=3 or shape[1]!=shape[2]):
        raise ValueError('模型输入不符合 WD14 或 PixAI 1.0 规范')
    size=shape[2]
    if not isinstance(size,int):raise ValueError('模型输入尺寸不受支持')
    cache.update(key=key,session=session,rows=rows,input_info=info,shape=shape,pixai=pixai,size=size,model=model.stem,fallbackReason=fallback,expectedProvider=session.get_providers()[0])
    return cache


def _image(path,options,state):
    import numpy as np
    from PIL import Image,ImageOps
    pixai,size,info=state['pixai'],state['size'],state['input_info']
    with Image.open(path) as im:
        image=ImageOps.exif_transpose(im).convert('RGBA')
        crop=options.get('crop')
        if crop is not None:
            if not isinstance(crop,(tuple,list)) or len(crop)!=4 or any(not isinstance(v,(float,int)) for v in crop):raise ValueError('局部裁剪格式错误')
            x,y,w,h=crop
            if min(x,y)<0 or min(w,h)<=0 or x+w>1.0000001 or y+h>1.0000001:raise ValueError('局部裁剪超出原图')
            width,height=image.size
            left=min(width-1,int(x*width));top=min(height-1,int(y*height))
            image=image.crop((left,top,min(width,max(left+1,round((x+w)*width))),min(height,max(top+1,round((y+h)*height)))))
        bg=Image.new('RGBA',image.size,'black' if pixai else 'white')
        bg.alpha_composite(image);image=bg.convert('RGB')
        ratio=size/max(image.size)
        image=image.resize(tuple(max(1,round(n*ratio)) for n in image.size),Image.Resampling.BICUBIC if pixai else Image.Resampling.LANCZOS)
        square=Image.new('RGB',(size,size),'black' if pixai else 'white')
        square.paste(image,((size-image.width)//2,(size-image.height)//2))
        dtype=np.float16 if info.type=='tensor(float16)' else np.float32
        if pixai:
            rgb=np.asarray(square,dtype=np.float32)/127.5-1.0
            return np.ascontiguousarray(rgb.transpose(2,0,1)[None,...],dtype=dtype)
        return np.ascontiguousarray(np.asarray(square,dtype=dtype)[:,:,::-1][None,...])


def _result(values,options,state,elapsed):
    import numpy as np
    rows=state['rows'];pixai=state['pixai']
    if len(values)!=len(rows):raise ValueError('模型与 CSV 标签数量不一致')
    values=np.asarray(values,dtype=np.float32)
    if not np.isfinite(values).all():raise ValueError('模型返回非有限分数，请检查模型精度与推理设备')
    output_name=state['session'].get_outputs()[0].name.lower()
    if values.size and ((pixai and output_name=='logits') or float(values.min())<0.0 or float(values.max())>1.0001):
        values=1.0/(1.0+np.exp(-np.clip(values,-80,80)))
    general_items,char_items,scores=[],[],{}
    raw_general,raw_characters=[],[]
    want_raw=options.get('raw_scores') is True
    excludes={t.strip().replace(' ','_').casefold() for t in options.get('exclude_tags','').split(',')}
    for (name,cat),value in zip(rows,values):
        if not (cat in ('0','4') or (pixai and cat in ('1','3','5','9'))):continue
        v=float(value)
        if want_raw:
            (raw_characters if cat=='4' else raw_general).append([name,round(v,7)])
        cutoff=options.get('character_threshold',.85) if cat=='4' else options.get('threshold',.35)
        if v>=cutoff and name.replace(' ','_').casefold() not in excludes:
            (char_items if cat=='4' else general_items).append((v,name));scores[name]=round(v,5)
    char_items.sort(key=lambda item:item[0],reverse=True);general_items.sort(key=lambda item:item[0],reverse=True)
    characters=[name for _,name in char_items]
    result={'tags':characters+[name for _,name in general_items],'characters':characters,'scores':scores,'model':state['model'],'provider':state['session'].get_providers()[0],'elapsed':round(elapsed,3)}
    if state['fallbackReason']:result['fallbackReason']=state['fallbackReason']
    if want_raw:result.update(rawGeneral=raw_general,rawCharacters=raw_characters)
    return result


def _run_arrays(arrays,state):
    import numpy as np
    session,info=state['session'],state['input_info']
    tensor=arrays[0] if len(arrays)==1 else np.concatenate(arrays,axis=0)
    values=session.run([session.get_outputs()[0].name],{info.name:tensor})[0]
    if session.get_providers()[0]!=state['expectedProvider']:
        raise ValueError('推理设备发生变化，已停止以避免静默使用 CPU')
    if len(values)!=len(arrays):raise ValueError('模型批量输出数量与输入数量不一致')
    return values


def infer(path,options,cache):
    start=time.monotonic()
    state=_session(options,cache)
    array=_image(path,options,state)
    values=_run_arrays([array],state)[0]
    return _result(values,options,state,time.monotonic()-start)


def infer_batch(requests,cache):
    """A bounded batch of independent WD14 images: one GPU session, isolated errors.
    Dynamic NHWC WD14 models use up to four images per run; larger PixAI uses two.
    Fixed batch=1 exports and CPU inference reuse the same session sequentially.
    A failed dynamic batch is retried as singles, not as a silently substituted CPU model.
    """
    if not isinstance(requests,list) or not 1<=len(requests)<=4:raise ValueError('WD14 批量请求必须包含 1–4 张图')
    results=[None]*len(requests)
    i=0
    while i<len(requests):
        request=requests[i];start=time.monotonic()
        try:
            options=request['options'];state=_session(options,cache)
        except Exception as e:
            results[i]={'error':str(e)};i+=1;continue
        # Batch only adjacent requests with the same model/device; thresholds can differ.
        def same(req):
            other=req.get('options') if isinstance(req,dict) else None
            return isinstance(other,dict) and all(other.get(k,default)==options.get(k,default)
                for k,default in (('model',None),('device','cpu'),('gpu_mem_limit_mb',None),('cuda_runtime',None)))
        dynamic=not isinstance(state['shape'][0],int)
        cuda=state['session'].get_providers()[0]=='CUDAExecutionProvider'
        limit=(2 if state['pixai'] else 4) if dynamic and cuda else 1
        until=i+1
        while until<len(requests) and until-i<limit and same(requests[until]):until+=1
        arrays,indices=[],[]
        for index in range(i,until):
            try:
                arrays.append(_image(requests[index]['path'],requests[index]['options'],state));indices.append(index)
            except Exception as e:results[index]={'error':str(e)}
        if arrays:
            try:
                values=_run_arrays(arrays,state)
                elapsed=time.monotonic()-start
                for index,row in zip(indices,values):
                    try:results[index]={'result':_result(row,requests[index]['options'],state,elapsed)}
                    except Exception as e:results[index]={'error':str(e)}
            except Exception:
                # Preserve the success of unaffected images, and avoid batching again on memory errors.
                for index,array in zip(indices,arrays):
                    began=time.monotonic()
                    try:
                        row=_run_arrays([array],state)[0]
                        results[index]={'result':_result(row,requests[index]['options'],state,time.monotonic()-began)}
                    except Exception as e:results[index]={'error':str(e)}
        i=until
    return results


def main():
    sys.stdout.reconfigure(encoding='utf-8');sys.stdin.reconfigure(encoding='utf-8');cache={}
    for line in sys.stdin:
        try:
            request=json.loads(line)
            result=infer(request['path'],request['options'],cache)
            print(json.dumps({'result':result},ensure_ascii=False),flush=True)
        except Exception as e:print(json.dumps({'error':str(e)},ensure_ascii=False),flush=True)

if __name__=='__main__':main()

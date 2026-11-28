"""Read-only static DSH connection adapter, adapted from TK Dataset Studio (MIT).
Copyright (c) 2026 TK Dataset Studio contributors. No host or session is created.
"""
import os,re
from pathlib import Path
from urllib.parse import urlsplit
import yaml
from dotenv import dotenv_values

class StaticLoader(yaml.SafeLoader): pass
StaticLoader.add_multi_constructor('tag:yaml.org,2002:js',lambda loader,suffix,node:None)
StaticLoader.add_multi_constructor('!',lambda loader,suffix,node:None)
def document(path,default=None):
    if not path.exists(): return default
    try: return yaml.load(path.read_text(encoding='utf-8-sig'),Loader=StaticLoader)
    except (OSError,yaml.YAMLError): raise ValueError('DSH 静态配置无法读取；不会执行动态配置') from None
def endpoint(value):
    value=str(value).strip().rstrip('/'); p=urlsplit(value)
    if p.scheme not in ('http','https') or not p.hostname or p.username or p.password or p.query or p.fragment:
        raise ValueError('API 地址必须为无凭据、查询或片段的 HTTP/HTTPS URL')
    return value
def snapshot():
    home=Path(os.environ.get('DSH_HOME',str(Path.home()/'.dsh')))
    rows=document(home/'profiles'/'web'/'cordis.patch.yml',[])
    if not isinstance(rows,list): raise ValueError('DSH 静态连接应为条目列表')
    known={r.get('id'):r.get('config',{}) for r in rows if isinstance(r,dict) and not r.get('disabled') and isinstance(r.get('config'),dict)}
    providers={}; wb=known.get('llm-workbuddy',{})
    if wb.get('baseURL'): providers['workbuddy']=wb
    for name,v in known.get('llm-pi-ai',{}).get('providers',{}).items():
        if isinstance(v,dict) and v.get('baseURL') and v.get('api') in ('openai-completions','openai-chat-completions'): providers[name]=v
    return home,known.get('agent-default-model',{}),providers
def bridge_part(url):
    """Prompt-bridge availability. Never raises: the panel still works without DSH."""
    import bridge
    url=url or 'http://127.0.0.1:3080'
    try:
        info=bridge.status(url)
        return {'ok':True,**info}
    except ValueError as e:
        return {'url':url,'ok':False,'providers':[],'error':str(e)}
    except Exception:
        return {'url':url,'ok':False,'providers':[],'error':'DSH 宿主未运行或未加载提示词桥接插件'}
def catalog():
    _,default,providers=snapshot()
    return {'default':default,'providers':[{'id':k,'url':endpoint(v['baseURL']),'models':[{'id':m['id'],'name':m.get('name',m['id'])} for m in v.get('models',[]) if isinstance(m,dict) and m.get('id')]} for k,v in providers.items()]}


SESSION_HEADERS = ('x-opencode-session', 'x-session-id')


def session_header(options, base_url, provider='', settings=None):
    choice = options.get('sessionHeader', 'auto')
    if choice in SESSION_HEADERS:
        return choice
    if choice == 'none':
        return ''
    if choice != 'auto':
        raise ValueError('会话标识设置无效')
    declared = (settings or {}).get('headers')
    if isinstance(declared, dict):
        for name in declared:
            if isinstance(name, str) and name.lower() in SESSION_HEADERS:
                return name.lower()
    url = urlsplit(base_url)
    if provider == 'opencode-go' or (url.hostname == 'opencode.ai' and url.path == '/zen/go/v1'):
        return 'x-opencode-session'
    return ''


def resolve(options):
    if options.get('source')=='manual':
        base_url = endpoint(options.get('url',''))
        return {'base_url':base_url,'key':options.get('key',''),'model':options.get('model',''),'provider':'manual','session_header':session_header(options, base_url)}
    home,default,providers=snapshot(); provider=options.get('provider') or default.get('provider'); v=providers.get(provider)
    if not v: raise ValueError('未找到 DSH 的静态 OpenAI 兼容连接')
    model=options.get('model') or (default.get('model') if provider==default.get('provider') else '')
    ref=v.get('apiKeyEnv','')
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',ref): raise ValueError('DSH 连接没有静态 apiKeyEnv 引用')
    doc=document(home/'.credentials.yaml',{}) or {}
    if doc and doc.get('version')!=1: raise ValueError('DSH 凭据必须为 version: 1')
    key=next((x.strip() for x in [(doc.get('refs') or {}).get(ref),os.environ.get(ref),dotenv_values(Path.cwd()/'.env').get(ref),dotenv_values(home/'.env').get(ref)] if isinstance(x,str) and x.strip()),'')
    if not key: raise ValueError('DSH 连接凭据未配置，请在 DSH 保存')
    base_url = endpoint(v['baseURL'])
    return {'base_url':base_url,'key':key,'model':model,'provider':provider,'session_header':session_header(options, base_url, provider, v)}

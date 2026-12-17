"""Build a local, non-redistributed tag reference library using Safebooru's DAPI.
Usage: python scripts/fetch-illustrations.py <new output directory>
"""
from pathlib import Path
import concurrent.futures as cf
import hashlib, html, json, re, sys, time, threading
from io import BytesIO
import requests
from PIL import Image

topics = {
    '表情': '微笑:smile 大笑:laughing 灿笑:grin 得意:smug 生气:angry 愁眉:frown 委屈:pout 害羞:embarrassed 惊讶:surprised 震惊:shocked 流泪:tears 哭泣:crying 困倦:sleepy 疑惑:confused 不满:annoyed 坏笑:smirk 面无表情:expressionless 眨眼:one_eye_closed 眯眼:squinting 闭眼笑:happy_eyes',
    '服装': '和服:kimono 浴衣:yukata 旗袍:china_dress 汉服:hanfu 女仆装:maid 围裙:apron 哥特风:gothic_lolita 洛丽塔:lolita_fashion 军装:military_uniform 西装:suit 礼裙:gown 白裙:white_dress 碎花裙:floral_dress 连帽衫:hoodie 毛衣:sweater 高领衫:turtleneck 针织衫:cardigan 大衣:coat 风衣:trench_coat 皮夹克:leather_jacket 运动服:tracksuit 盔甲:armor 斗篷:cape 雨衣:raincoat 水手服:serafuku 裤装:pants',
    '背景': '森林:forest 雪景:snow 城市:cityscape 街道:street 车站:train_station 室内:indoors 教室:classroom 图书馆:library 卧室:bedroom 咖啡馆:cafe 海滩:beach 海面:ocean 湖泊:lake 樱花:cherry_blossoms 花田:flower_field 庭园:garden 黄昏:sunset 星空:starry_sky 神社:shrine 城堡:castle 废墟:ruins 山川:mountain 赛博城市:cyberpunk 雨景:rain',
    '动作':'挥手:waving 奔跑:running 跳跃:jumping 阅读:reading 舞蹈:dancing 回首:looking_back 伸展:stretching 敬礼:salute 抱臂:crossed_arms 比心:heart_hands',
    '光影':'逆光:backlighting 斑驳光:dappled_sunlight 夕照:sunlight 辉光:glowing 轮廓光:rim_lighting 体积光:light_rays',
    '构图':'俯视:from_above 仰视:from_below 倾斜镜头:dutch_angle 特写:close-up 广角:wide_shot 侧面:profile',
}
# Select actual source tags only. Never carry over the other subject's identity.
extras = {
    '表情':'closed_eyes closed_mouth open_mouth parted_lips blush light_blush full-face_blush furrowed_brow raised_eyebrows raised_eyebrow half-closed_eyes wide_eyes trembling watery_eyes tears_of_joy crying_with_eyes_open clenched_teeth teeth sweatdrop nervous nervous_smile wavy_mouth puffy_cheeks surprised open_mouth happy sad scowl worried serious bored drooling pout v-shaped_eyebrows smile',
    '服装':'japanese_clothes chinese_clothes obi sash bow bowtie necktie neck_ribbon scarf muffler frills lace_trim lace long_sleeves short_sleeves sleeveless wide_sleeves detached_sleeves puffy_sleeves puffy_short_sleeves bell_sleeves collared_shirt sailor_collar high_collar vest jacket shirt skirt pleated_skirt dress long_skirt long_dress gloves elbow_gloves boots shoes hat beret bonnet ribbon hood buttons belt frilled_dress corset blouse capelet cloak shorts bowtie school_uniform layered_clothes patterned_clothing striped_clothes floral_print checkered_clothes pinstripe_pattern gold_trim embroidery knit sweater_vest waistcoat waist_apron shoulder_armor pauldrons',
    '背景':'outdoors scenery indoors sky cloud cloudy_sky blue_sky night night_sky day sunset dusk morning dawn twilight stars star_(sky) moon full_moon crescent_moon tree trees grass flower bush water road building bridge skyscraper house fence wooden_floor window curtains desk chair table bookshelf book lamp lantern stairs torii tatami train railroad_tracks sand waves horizon river waterfall path field hill sunlight reflection fog autumn_leaves maple_leaf petals bamboo nature rocks city ruins street_lamp stone_wall arch column chandelier couch bed pillow potted_plant carpet park bench puddle power_lines utility_pole sidewalk sign boat castle tower cloudscape cloud sea_of_clouds',
    '动作':'standing sitting walking crouching kneeling leaning_forward leaning_back outstretched_arm outstretched_arms arms_up arm_up hand_up hand_on_hip hands_on_hips holding_book hands_together crossed_legs floating reaching arms_behind_back hand_on_own_chest looking_over_shoulder',
    '光影':'shadow shade sunlight lens_flare bloom light_particles light_rays sunbeam backlighting silhouette reflection glowing_light caustics light_fog neon_lights colored_lighting dramatic_lighting chiaroscuro',
    '构图':'from_side from_behind facing_viewer centered composition depth_of_field blurry_background fisheye perspective foreshortening pov cowboy_shot upper_body full_body wide_shot very_wide_shot close-up extreme_close-up vanishing_point symmetry dutch_angle',
}
deny = re.compile(r'ai_generated|ai-assisted|ai-generated|ai_assisted|comic|multiple_views|speech_bubble|text_focus|screenshot|photorealistic|^photo$|3d|cosplay|watermark|sketch|monochrome|animated|lowres|chibi|sample_watermark|nude|bikini|underwear|panties|cleavage|lingerie|swimsuit|see-through|suggestive|sexual|breasts|loli$|shota$|meme|collage|character_sheet|english_text|japanese_text|chinese_text|comic_strip')
colored = re.compile(r'(?:red|orange|yellow|green|blue|purple|pink|brown|white|black|grey|multicolored|beige|navy_blue|light_blue|dark_blue|striped|checkered|frilled|plaid|floral|fur-trimmed|layered|long)_(?:dress|skirt|shirt|jacket|blouse|kimono|coat|ribbon|scarf|vest|suit|gloves|cape|sweater|pants|hoodie|apron|bow|necktie|armor|boots)')
def prompt(category,topic,tags):
    vocabulary = set(extras[category].split()) | {t.split(':')[1] for t in topics[category].split()}
    selected = [s for s in tags if s in vocabulary or (category=='服装' and colored.fullmatch(s))]
    return list(dict.fromkeys([topic]+selected))[:16]

local = threading.local()
def get(url, **kw):
    if not hasattr(local,'session'):
        local.session = requests.Session()
        local.session.trust_env=False
        local.session.proxies={'https':'http://127.0.0.1:7890'}
    r=local.session.get(url, timeout=15, allow_redirects=False,**kw)
    if r.status_code!=200: raise ValueError(r.status_code)
    return r

def query(category,name,topic):
    qualifier='no_humans' if category=='背景' else 'solo' if category in ('服装','表情','动作') else ''
    for attempt in range(3):
        try:
            params=dict(page='dapi',s='post',q='index',json=1,tags=' '.join(filter(None,[topic,qualifier,'rating:general','sort:score:desc'])),limit=150)
            posts=get('https://safebooru.org/index.php',params=params).json()
            candidates=[]
            for p in posts:
                tags=html.unescape(p['tags']).split()
                if p['rating']!='general' or topic not in tags or (qualifier and qualifier not in tags) or any(deny.search(t) for t in tags):continue
                if min(p['width'],p['height'])<650 or max(p['width'],p['height'])<1024 or p['width']*p['height']>24000000:continue
                if category=='背景' and any(re.search(r'girl|boy|person|human(?!s)|1other',t) for t in tags):continue
                if category=='表情' and ('full_body' in tags or 'from_behind' in tags):continue
                if category=='服装' and ('close-up' in tags or 'portrait' in tags):continue
                url=p.get('sample_url') or p['file_url']
                if not re.fullmatch(r'https://safebooru\.org/(?:samples|images)/\d+/[\w.-]+\.(?:jpg|png|jpeg|webp)',url):continue
                words=prompt(category,topic,tags)
                if len(words)<(4 if category in ('背景','服装') else 2):continue
                rank=len(words)+min(20,int(p['score']))/3
                if category=='表情' and {'portrait','close-up','upper_body'}.intersection(tags):rank+=10
                if category=='服装' and 'full_body' in tags:rank+=8
                candidates.append((rank,dict(id=int(p['id']),category=category,name=name,tags=words,url=url)))
            return [x for _,x in sorted(candidates,key=lambda item:-item[0])]
        except Exception as e:
            time.sleep(2+attempt)
    return []

def download(row):
    try:
        with get(row['url'],stream=True) as r:
            data=bytearray()
            for chunk in r.iter_content(65536):
                data.extend(chunk)
                if len(data)>6000000:return
        with Image.open(BytesIO(data)) as im:
            if im.format not in ['JPEG','PNG','WEBP'] or min(im.size)<450 or max(im.size)>5000:return
            im.load()
            ext=im.format.lower()
            size=im.size
        return dict(row,ext=ext,width=size[0],height=size[1],sha256=hashlib.sha256(data).hexdigest()),data
    except Exception:
        return

def curate(folder, filename="catalog.json"):
    records=json.loads((folder/'index.json').read_text(encoding='utf8'))
    seen=set()
    result=[]
    for row in records:
        words=row['tags']
        kind=row['category']
        if kind=='动作':
            verbs={v.split(':')[1] for v in topics[kind].split()}
            words=[words[0]]+[w for w in words[1:] if w not in verbs]
        if kind=='服装':
            # A picture may contain two outfits. Avoid forcing two colors onto one item.
            colors=[w for w in words if re.match(r'^(red|orange|yellow|green|blue|purple|pink|brown|white|black|grey|beige)_',w)]
            parts=[w.split('_',1)[1] for w in colors]
            words=[w for w in words if w==words[0] or w not in colors or parts.count(w.split('_',1)[1])==1]
            # Drop generic duplicates of specific items, such as dress next to white_dress.
            words=[w for w in words if w==words[0] or not any(a.endswith('_'+w) for a in words)]
        if kind=='背景':
            words=[w for w in words if w not in ('sign','scenery')]
        if kind=='表情':
            words=[w for w in words if w not in ('teeth','drooling','fang','eyebrows_visible_through_hair')]
        if any({a,b} <= set(words) for a,b in [('closed_mouth','open_mouth'),('day','night'),('indoors','outdoors'),('closed_eyes','wide_eyes'),('full_body','close-up'),('standing','sitting'),('frown','smile')]):continue
        key=tuple(sorted(words))
        if key in seen:continue
        seen.add(key)
        result.append(dict(row,tags=words))
    target=folder/filename
    with target.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False)
    print('Cards',len(result))

def main(folder):
    folder.mkdir(parents=True,exist_ok=False)
    used=set()
    hashes=set()
    records=[]
    tasks=[(cat,*t.split(':')) for cat,v in topics.items() for t in v.split()]
    with cf.ThreadPoolExecutor(2) as queries, cf.ThreadPoolExecutor(5) as images:
        queries_list=[queries.submit(query,*t) for t in tasks]
        def next_images():
            for job,(cat,name,tag) in zip(queries_list,tasks):
                rows=[r for r in job.result() if r['id'] not in used][:8]
                used.update(r['id'] for r in rows)
                print(cat,name,len(rows),flush=True)
                yield from rows
        for result in images.map(download,next_images()):
            if not result:continue
            row,data=result
            if row['sha256'] in hashes:continue
            hashes.add(row['sha256'])
            (folder/(str(row['id'])+'.'+row['ext'])).write_bytes(data)
            records.append(row)
            if len(records)%40==0:print('Saved',len(records),flush=True)
    assert records
    (folder/'index.json').write_text(json.dumps(records,ensure_ascii=False),encoding='utf8')
    print('Total',len(records))
    curate(folder)
if __name__=='__main__':main(Path(sys.argv[1]))

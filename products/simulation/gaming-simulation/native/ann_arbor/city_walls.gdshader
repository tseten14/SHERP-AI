shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;
#include "res://ann_arbor/block.gdshaderinc"

// Offline compilation stores a 24-bit paint swatch and a stable trim code
// in UV2. Every triangle of one elevation has the same pair in both LODs.
global uniform float facade_night;
uniform sampler2D rooms : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D brick : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D ashlar : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D siding : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D panel : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D shingles : filter_linear_mipmap_anisotropic, repeat_enable;
varying flat vec3 paint;
varying flat int family;
varying flat float variant;
varying vec2 plan;
varying vec3 sample_point;
varying vec3 across;
varying vec3 vertical;

void vertex(){
    int rgb = int(UV2.x);
    vec3 color = vec3(float(rgb>>16),float((rgb>>8)&255),float(rgb&255))/255.;
    paint = pow(color,vec3(2.2));
    family = int(UV2.y)>>8;
    variant = float(int(UV2.y)&255);
    vec3 position = (MODEL_MATRIX * vec4(VERTEX,1.)).xyz;
    vec3 outward = MODEL_NORMAL_MATRIX * NORMAL;
    sample_point = position + outward*.72;
    vec3 right = vec3(outward.z,0.,-outward.x);
    if(length(right)<.01) right = vec3(1.,0.,0.);
    right=normalize(right);
    plan = family==11 ? UV : vec2(dot(position,right),-position.y)/3.2;
    across = mat3(VIEW_MATRIX) * right;
    vertical = mat3(VIEW_MATRIX) * cross(outward,right);
}

float noise_at(vec2 cell) {
    vec3 p = fract(cell.xyx * vec3(.1031, .1030, .0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}

float inside(float d, float aa){
    return 1.-smoothstep(-aa,aa,d);
}

void fragment(){
    int kind = family & 15;
    bool door = family>=16 && UV.x>=0. && UV.x<1. && UV.y<1.;
    bool shop = kind==8;
    bool wood = kind==4;
    bool ribbon = kind==5;
    bool factory = kind==6 || kind==7;
    bool deco = kind==12;
    bool arch = kind==1;
    bool paired = kind==2;
    bool stone = kind==3 || deco || kind==10;
    vec3 tile;
    vec2 uv = plan + vec2(fract(variant*.376),0.);
    if(kind==11) tile = texture(shingles,uv).rgb;
    else if(stone) tile = texture(ashlar,uv).rgb;
    else if(wood) tile = texture(siding,uv).rgb;
    else if(ribbon || factory) tile = texture(panel,uv).rgb;
    else tile = texture(brick,uv).rgb;
    vec3 color = paint * tile.r*1.53;
    vec2 bump = tile.gb*2.-1.;
    float gloss = 0.;
    vec3 light = vec3(0.);
    if(kind!=11 && kind!=9) {
        vec2 p = fract(UV);
        float aa = clamp(max(fwidth(UV.x),fwidth(UV.y))*.63,.0009,.075);
        float detail = 1.-smoothstep(.012,.055,aa);
        vec2 id = floor(UV) + vec2(variant,variant*1.713);
        float tenant = noise_at(id);
        float age = noise_at(vec2(variant,6.));
        float light_trim = step(.55,age);
        vec3 trim = mix(vec3(.065,.057,.048),vec3(.69,.624,.506),light_trim);
        vec3 frame = mix(vec3(.025,.03,.032),vec3(.09,.061,.04),age);
        if(wood) {
            frame = mix(vec3(.76,.71,.63),vec3(.058,.054,.049),step(.8,age));
            trim = mix(vec3(.79,.76,.68),paint*.6,step(.88,age));
        }
        vec2 q = vec2(p.x-.5,p.y-.49);
        float w = .204+.046*age;
        float h = .27+.045*fract(variant*.327);
        if(arch){w=.194+.036*age; h=.301;}
        if(wood){w=.155+age*.071; h=.216; q.y-=.03;}
        if(stone){w=deco?.17:.232; h=deco?.355:.274;}
        if(paired){w=.381; h=.269;}
        if(ribbon){w=.468; h=.27+age*.124;}
        if(factory){w=.37; h=.121; q.y-=.151;}
        if(shop){w=.437; h=.33; q.y+=.052;}
        if(kind==10){w=.447; h=.291;}
        if(door){w=.166; h=.338; q.y=p.y-.395;}
        float jamb = abs(q.x)-w;
        float head = q.y-h;
        if(arch && !door) head = length(vec2(q.x*.84,max(head+.166,0.)))-.166;
        float lintel = max(head,-q.y-h);
        float opening = max(jamb,lintel);
        float stone_edge = inside(opening-.043,aa);
        float sash = inside(opening-.017,aa);
        float glass = inside(opening,aa);
        float valid = step(0.,UV.y);
        if(kind==7) valid = 0.;
        stone_edge *= valid;
        sash *= valid;
        glass *= valid;
        // Projected courses, window heads and under-sill occlusion.
        float shade = inside(max(jamb-.068,abs(q.y+h+.052)-.052),aa)*valid;
        color *= 1.-.35*shade*(1.-smoothstep(0.,.115,-q.y-h));
        float drip = inside(max(jamb-.056,abs(q.y+h+.029)-.019),aa) * valid;
        float cap = inside(max(jamb-.047,abs(q.y-h-.035)-.025),aa) * valid;
        if(ribbon || factory || shop) {drip=0.;cap=0.;}
        if(arch) cap = inside(max(abs(head-.03)-.024,jamb-.045),aa)*step(h-.16,q.y)*valid;
        float band = inside(abs(p.y-.955)-.016,aa);
        if(deco) band = inside(abs(p.x-.5)-.245,aa);
        if(!wood && kind!=7 && !door){
            color = mix(color, mix(trim,paint*.52,age), band*.64);
        }
        if(wood && !door && age<.55) {
            float shutters = inside(max(abs(jamb-.093)-.052,abs(q.y)-h-.025),aa)*valid;
            vec3 timber = mix(vec3(.032,.052,.049),vec3(.115,.035,.026),age*1.7);
            color = mix(color,timber*(1.+detail*.21*cos(q.y*223.)),shutters);
        }
        if(!wood && !factory && !shop && !ribbon) {
            trim = mix(vec3(.675,.55,.399),paint*1.4,age*.74);
        }
        color = mix(color,trim*(.78+tile.r*.34),max(stone_edge,max(cap,drip)));
        color = mix(color,frame,sash);
        float rail = inside(abs(q.y+.026)-.009,aa);
        float mullion = inside(abs(q.x)-.008,aa);
        if(arch || wood) {
            rail = max(rail,inside(abs(q.y-.101)-.005,aa)*light_trim);
        }
        if(paired || shop || ribbon || factory) {
            float spacing = w/(shop || factory?1.5:2.);
            mullion = max(inside(abs(q.x)-.015,aa),inside(abs(fract(q.x/spacing+.5)-.5)*spacing-.006,aa));
            rail = inside(abs(q.y-h*.56)-.012,aa);
        }
        if(kind==10) {rail=inside(abs(q.y+.192)-.028,aa);mullion=0.;}
        if(door) {rail=inside(abs(q.y-.136)-.142,aa);mullion=0.; glass*=rail;rail=0.;}
        float bars = max(mullion,rail);
        if(deco) bars=max(bars,inside(abs(abs(q.x)-.092)-.007,aa));
        vec2 span = vec2(w,h)*2.;
        vec2 look = vec2(dot(VIEW,across),dot(VIEW,vertical));
        vec2 local = clamp(.83*q/span-.13*look,vec2(-.47),vec2(.47));
        float room = floor(noise_at(id+vec2(1.4,5.))*4.);
        float row = shop ? 3. : (ribbon || factory ? 1. : (tenant<.19?2.:0.));
        vec2 atlas = (vec2(room,row)+.5+vec2(local.x,-local.y))*.25;
        vec3 interior=textureGrad(rooms,atlas,.2*dFdx(UV)/span,.2*dFdy(UV)/span).rgb;
        float warm = noise_at(id+vec2(8.2,2.3));
        vec3 window=interior * mix(vec3(.57,.71,.9),vec3(.89,.73,.61),warm) * (.46+.62*tenant);
        if(!shop && !factory && !door) {
            float shade_h = (warm-.46)*h;
            float blind = step(.65,tenant)*smoothstep(shade_h-aa,shade_h+aa,q.y);
            window = mix(window,vec3(.31,.27,.218)*(.91+.09*cos(q.y*176.)*detail),blind*.73);
        }
        vec3 reflection = mix(vec3(.026,.044,.059),vec3(.19,.279,.35),smoothstep(-.2,.4,-look.y));
        window=mix(window,reflection,(ribbon?.55:.28)*(1.-facade_night));
        window *= .47+.53*smoothstep(0.,.103,-opening);
        if(kind==10) window=vec3(.029,.025,.023);
        if(door) color=mix(color,mix(vec3(.255,.048,.016),vec3(.017,.065,.066),age),inside(opening-.001,aa));
        gloss=glass*(1.-bars*detail);
        color = mix(color,window,gloss);
        float occupied=step(shop?.26:.64,tenant)*facade_night;
        if(kind!=10) light = mix(vec3(1.,.48,.19),vec3(.95,.8,.58),warm)*gloss*occupied*(window*2.2+.064);
        bump *= 1.-sash;
    }
    NORMAL = normalize(NORMAL+.74*(across*bump.x+vertical*bump.y));
    ALBEDO = color;
    ROUGHNESS = mix(.81,.16,gloss);
    SPECULAR = mix(.28,.79,gloss);
    METALLIC = .08*gloss;
    vec4 block = block_light(sample_point.xz);
    float weight = block.a*(1.-smoothstep(17.,32.,sample_point.y));
    AO = mix(1.,.36+.64*block.r,weight);
    EMISSION = light + color*vec3(1.,.72,.52)*block.g*weight*(.54-.49*facade_night);
}

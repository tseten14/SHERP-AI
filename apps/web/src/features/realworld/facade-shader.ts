import { Style } from "./facade-layout";

// UVs in the original buffer are metric. Fitted coordinates only control
// architectural details, keeping the scale of the brickwork independent.
export const bayLayout = `
  vec2 grid = fitted.xy;
  float family = floor(fitted.z+.5);
  bool deck = family==${Style.Deck}.;
  bool curtain = family==${Style.Curtain}.;
  bool panel = family==${Style.Panel}.;
  bool home = family==${Style.Siding}.;
  bool arcade = family==${Style.Arcade}.;
  bool college = family==${Style.Collegiate}.;
  bool limestone = family==${Style.Stone}.;
  bool metal = family==${Style.Metal}.;
  bool residence = family==${Style.Munger}. || family==${Style.Apartment}.;
  bool shop = family==${Style.Shop}. && grid.y<1.;
  bool mechanical = family==${Style.Utility}.;
  float seed = floor(identity*1024.+.5);
  float bayFade=smoothstep(.14,.58,max(fwidth(grid.x),fwidth(grid.y)));
  vec2 p=fract(grid)-.5, aa=clamp(fwidth(grid),vec2(.002),vec2(.13));
  float bayId=roomHash(floor(grid)+mod(seed,127.));
  float baySalt=roomHash(floor(grid)+mod(seed,113.)+vec2(11.,37.));
  vec2 opening=vec2(.266,.289);
  if(curtain)opening=vec2(.478,.405);
  if(panel)opening=vec2(.408,.294);
  if(home||limestone)opening=vec2(.201,.264);
  if(residence)opening=vec2(.34,.315);
  if(metal)opening=vec2(.37,.116);
  if(shop)opening=vec2(.452,.384);
  if(deck)opening=vec2(.46,.333);
  p.y-=deck?.102:metal?.18:shop?0.:.045;
  float groundMask=step(.5,fitted.w)*step(.0,grid.y)*step(floor(grid.y)+.94,fitted.w);
  if(mechanical)groundMask=0.;
  // Arched brick heads follow the top of the opening. The reveals have
  // a continuous shaded return below them, even on an oblique view.
  vec2 cut=p;
  if(arcade || (limestone && grid.y<1.))cut.y+=max(0.,p.y)*.49*pow(min(1.2,abs(p.x)/opening.x),2.);
  float rim=curtain?.011:deck?.0:home?.034:.024;
  float frame=rectangle(cut,opening+rim,aa)*groundMask;
  float windowPane=rectangle(cut,opening,aa)*groundMask;
  vec2 UV=frontage*vec2(1.35,1.18);
  vec3 surfaceColor=texture2D(map,UV).rgb;
  vec3 masonry=surfaceColor*mix(vec3(.97),vColor.rgb,.27);
  float ledge=rectangle(p+vec2(0.,opening.y+.018),vec2(opening.x+.052,.02),aa)*groundMask;
  if(curtain||deck||panel||shop)ledge=0.;
`;

export const streetElevation = `
  float luminanceWall=dot(surfaceColor,vec3(.2126,.7152,.0722));
  float grit=clamp(.87+luminanceWall*1.4,.78,1.34);
  float firing=fract(seed*.38196);
  float nearDetail=(1.-smoothstep(.038,.14,aa.x));
  vec3 trim=vec3(.52,.45,.34);
  vec3 casing=vec3(.038,.04,.037);
  vec2 f=fract(grid);
  if(college){
    masonry=mix(surfaceColor*vec3(1.49,1.08,.9),luminanceWall*vec3(2.65,.82,.42),.38)*1.24;
    float belt=1.-smoothstep(.032,.05+aa.y,abs(f.y-.072));
    masonry=mix(masonry,trim,belt*.86);
    casing=mix(vec3(.063,.056,.039),vec3(.37,.32,.24),step(.78,firing));
  }else if(family==${Style.Buff}. || family==${Style.Brick}. || arcade || family==${Style.Apartment}. || family==${Style.Shop}.){
    vec3 clay=mix(vec3(1.33,.92,.79),vec3(2.,1.53,1.14),firing);
    masonry=family==${Style.Buff}. ? luminanceWall*mix(vec3(3.48,2.22,1.35),vec3(4.,3.49,2.84),firing):surfaceColor*clay;
    masonry*=mix(vec3(1.),.72+vColor.rgb,.4);
    if(arcade) casing=vec3(.22,.105,.055);
    if(!shop && !arcade && firing<.64)casing=vec3(.39,.35,.29);
  }else if(home||mechanical){
    vec3 paint=mix(vec3(.175,.245,.26),vec3(.68,.634,.51),firing);
    if(firing<.23)paint=vec3(.22,.29,.235);
    float lap=fract(frontage.y*17.);
    masonry=paint*mix(1.,.69+.31*smoothstep(.02,.22,lap),1.-smoothstep(.006,.03,aa.y));
    casing=trim=vec3(.73,.70,.62);
    if(!mechanical && firing>.55){
      float shutter=rectangle(vec2(abs(p.x)-.289,p.y),vec2(.044,.291),aa)*groundMask;
      masonry=mix(masonry,vec3(.024,.052,.051),shutter*nearDetail);
    }
  }else if(deck||panel||limestone){
    vec3 stone=deck?vec3(.39,.36,.30):panel?mix(vec3(.135,.16,.176),vec3(.59,.52,.42),step(.42,firing)):vec3(.64,.54,.406);
    vec2 seam=abs(fract(grid*vec2(limestone?2.:1.,limestone?6.:2.)+.5)-.5);
    float joint=(1.-smoothstep(.004,.012+aa.x,min(seam.x,seam.y)))*nearDetail;
    float grain=deck||panel ? .98+.07*luminanceWall : grit;
    masonry=stone*grain*(1.-.43*joint);
    if(deck){
      float shadow=smoothstep(.04,.13,abs(f.y-.045));
      masonry*=.64+.36*shadow;
    }
  }else if(curtain||metal){
    masonry=curtain?vec3(.044,.071,.085):vec3(.28,.31,.32);
    float rib=fract(frontage.x*16.);
    if(metal)masonry*=mix(1.,.89+.11*sin(rib*6.283),1.-smoothstep(.005,.05,aa.x));
  }
  // Rusticated foundations, lintels, brick piers and weathering at floor edges.
  float base=1.-smoothstep(.105-aa.y,.105+aa.y,grid.y);
  if(!curtain&&!metal&&!shop&&!home&&!deck){
    float head=rectangle(cut-vec2(0.,opening.y+.052),vec2(opening.x+.05,.026),aa);
    if(!arcade && !panel)masonry=mix(masonry,trim,head*groundMask*nearDetail);
    masonry=mix(masonry,vec3(.229,.21,.18)*grit,base);
    float pier=1.-smoothstep(.052,.069+aa.x,abs(fract(grid.x*.333333+.5)-.5));
    if(college||arcade)masonry*=1.-.18*pier*nearDetail;
  }
  float shade=rectangle(p+vec2(.012,opening.y+.06),vec2(opening.x+.062,.037),aa);
  masonry=mix(masonry,trim,ledge)*(1.-.35*shade*nearDetail*groundMask);
  masonry*=mix(.58,1.,smoothstep(-.09,.58,frontage.y));
  masonry*=1.-.19*(1.-smoothstep(.0,.13,abs(fitted.w-grid.y-.11)))*step(1.,fitted.w);
  // Shade the underside of the lintel and brighten the sill return.
  // Both follow the fitted bay, including split and arched walls.
  float revealBand=rectangle(cut,opening+rim+.026,aa)-frame;
  float lip=smoothstep(-.2,.24,cut.y);
  masonry*=1.+revealBand*nearDetail*groundMask*mix(-.31,.13,lip);
  if(shop){
    float bulkhead=1.-smoothstep(.082,.104+aa.y,grid.y);
    masonry=mix(masonry,vec3(.065,.082,.075)*grit,bulkhead);
  }
  diffuseColor.rgb=mix(masonry,casing,frame);
`;

export const glazing = `
  vec3 view=normalize(vViewPosition);
  vec3 wallNormal=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
  vec3 along=dFdy(vViewPosition)*dFdx(frontage.y)-dFdx(vViewPosition)*dFdy(frontage.y);
  vec3 up=dFdx(vViewPosition)*dFdy(frontage.x)-dFdy(vViewPosition)*dFdx(frontage.x);
  float facing=max(.18,abs(dot(view,wallNormal)));
  vec2 ray=vec2(dot(view,along)/max(.000001,length(along)),dot(view,up)/max(.000001,length(up)))/facing;
  vec2 reveal=cut+ray*vec2(.036,.031);
  float visibleGlass=rectangle(reveal,opening,aa);
  // Each atlas tile is cropped inside its border. Use continuous derivatives
  // for the mip level across bay edges, then fade to analytic glass in the distance.
  vec2 through=p/(2.*opening)+.5;
  vec2 sceneUv=clamp(through*.78+.11+clamp(ray*.061,vec2(-.16),vec2(.16)),.055,.945);
  float col=min(3.,floor(bayId*4.));
  if(baySalt>.52) sceneUv.x=1.-sceneUv.x;
  float row=shop?0.:(residence||home) && baySalt>.31?3.:curtain?1.:(baySalt>.69?1.:2.);
  if(!shop && !curtain && baySalt<.22)row=1.;
  vec3 interior=vec3(.061,.09,.115);
  float usePhoto=roomReady*(1.-smoothstep(.026,.10,max(aa.x,aa.y)));
  vec2 tileScale=.25*.78/(opening*2.);
  vec2 tileX=dFdx(grid)*tileScale, tileY=dFdy(grid)*tileScale;
  if(usePhoto>.001 && windowPane>.001 && !deck){
    vec3 photo=textureGrad(rooms,(vec2(col,row)+sceneUv)*.25,tileX,tileY).rgb;
    interior=mix(interior,photo*mix(.31,1.12,baySalt),usePhoto);
  }
  float occupied=step(shop?.22:.64,baySalt);
  vec3 reflection=inverseTransformDirection(reflect(-view,wallNormal),viewMatrix);
  float sky=smoothstep(-.11,.30,reflection.y+.06*sin(reflection.x*19.));
  float grazing=pow(1.-facing,3.);
  vec3 skyLight=mix(vec3(.061,.076,.078),vec3(.28,.445,.606),sky);
  // The reflected environment is shared across panes. Its coordinates
  // follow the eye and the continuous wall, independently of each room.
  vec2 environmentUv=vec2(.5+.32*reflection.x-.21*reflection.z+frontage.x*.021,
                         .64+.33*reflection.y+frontage.y*.028);
  environmentUv.x=1.-abs(mod(environmentUv.x,2.)-1.);
  environmentUv.y=clamp(environmentUv.y,.515,.985);
  vec2 parked=vec2(fract(grid.x*.37+.29*floor(grid.y)+.064*ray.x),
                    clamp(.137+through.y*.178+.016*ray.y,.066,.447));
  vec2 envUv=deck?parked:environmentUv;
  vec2 envX=dFdx(envUv),envY=dFdy(envUv);
  float localDetail=contextReady*(1.-smoothstep(.055,.16,max(aa.x,aa.y)));
  vec3 sampleColor=vec3(0.);
  if(windowPane>.001 && localDetail>.001)
    sampleColor=textureGrad(contextAtlas,envUv,envX,envY).rgb;
  skyLight=mix(skyLight,sampleColor*vec3(.55,.69,.79)+vec3(.022,.032,.046),localDetail*(1.-night));
  vec3 glassColor=mix(interior,skyLight,((curtain?.71:shop?.115:.24)+.245*grazing)*(1.-night*.86));
  glassColor=mix(glassColor,vec3(.036,.03,.021),.82*(1.-visibleGlass)*nearDetail);
  float transom=1.-smoothstep(.006,.012+aa.y,abs(p.y-opening.y*(home?.06:.51)));
  float bars=1.-smoothstep(.005,.012+aa.x,abs(p.x));
  if(college||residence||panel)bars=1.-smoothstep(.005,.013+aa.x,abs(abs(p.x)-opening.x*.347));
  if(curtain || home)bars=0.;
  if(shop){
    bars=1.-smoothstep(.004,.009+aa.x,abs(abs(p.x)-.245));
    transom=1.-smoothstep(.008,.017+aa.y,abs(p.y-.207));
  }
  if(curtain)transom*=.38;
  windowPane*=1.-max(bars,transom)*nearDetail*.94;
  if(deck){

    float rail=1.-smoothstep(.006,.016+aa.y,abs(p.y+.28));
    vec3 cavity=mix(vec3(.016,.019,.019),vec3(.088,.081,.068),smoothstep(-.03,.29,p.y));
    cavity=mix(cavity,sampleColor*1.9+vec3(.012,.014,.017),localDetail*.91);
    glassColor=mix(cavity,vec3(.165,.155,.143),rail*nearDetail);
    windowPane=rectangle(cut,opening,aa)*groundMask;
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,glassColor,windowPane);
  float coverage=4.*opening.x*opening.y*groundMask;
  diffuseColor.rgb=mix(diffuseColor.rgb,mix(masonry,vec3(.092,.122,.143),coverage),bayFade);
  windowPane=deck?0.:mix(windowPane,coverage,bayFade);
  float lamp=windowPane*mix(occupied,.33,bayFade)*night;
  vec3 roomLight=mix(vec3(.21,.13,.052),interior*vec3(2.7,1.85,1.26),usePhoto*.87);
`;

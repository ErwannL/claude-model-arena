'use strict';
/* ===== Shaders : voiture, roues, glissières, particules ===== */
const GL_SDF = `
float rr(vec2 p, vec2 b, float r){ vec2 d=abs(p)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
`;
const VS_CAR_DEPTH = GL_HEAD + `layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform mat4 uModel; void main(){ gl_Position=uVP*(uModel*vec4(aPos,1.)); }`;
const VS_CAR = GL_HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aMat;
uniform mat4 uVP; uniform mat4 uModel; uniform float uUseDent; uniform vec4 uDent[6]; uniform vec4 uDentP[6];
out vec3 vObj; out vec3 vW; out vec3 vNw; out vec3 vNo; out float vMat; out float vDent;
float h13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec3 p=aPos; float dsum=0.;
  if(uUseDent>0.5){
    for(int i=0;i<6;i++){
      vec3 dv=uDent[i].xyz-aPos; float r=length(dv)/max(uDent[i].w,0.01); float f=exp(-r*r*1.6)*uDentP[i].x;
      float j=0.55+0.9*h13(floor(aPos*26.)+float(i)*3.1);
      p+=normalize(mix(-aNor,dv/(length(dv)+1e-4),0.45))*f*j; dsum+=f;
    }
  }
  vObj=aPos; vNo=aNor; vDent=dsum; vMat=aMat;
  vec4 w=uModel*vec4(p,1.); vW=w.xyz; vNw=mat3(uModel)*aNor; gl_Position=uVP*w;
}`;
const CAR_YTOP = (() => {
  const pts = CAR.topPts; const xs = pts.map(p => p[0].toFixed(3)).join(','), ys = pts.map(p => p[1].toFixed(3)).join(',');
  return `const int NT=${pts.length}; const float TX[NT]=float[NT](${xs}); const float TY[NT]=float[NT](${ys});
float ytopF(float x){ if(x<=TX[0]) return TY[0]; for(int i=0;i<NT-1;i++){ if(x<TX[i+1]){ float t=(x-TX[i])/(TX[i+1]-TX[i]); t=t*t*(3.-2.*t)*0.35+t*0.65; return mix(TY[i],TY[i+1],t);} } return TY[NT-1]; }`;
})();
const FS_CAR = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_FS_OUT + GL_SDF + CAR_YTOP + `
in vec3 vObj; in vec3 vW; in vec3 vNw; in vec3 vNo; in float vMat; in float vDent;
uniform float uPart; uniform vec3 uPaint; uniform float uHead; uniform float uTail; uniform float uGlassBreak; uniform float uWet;
float vor(vec2 p, out float edge){ vec2 i=floor(p), f=fract(p); float d1=9., d2=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); vec2 o=hash22(i+g); vec2 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;} else if(d<d2) d2=d; } edge=sqrt(d2)-sqrt(d1); return sqrt(d1); }
void main(){
  vec3 P=vObj, No=normalize(vNo); vec3 Nw=normalize(vNw);
  vec3 V=normalize(uCam-vW);
  if(!gl_FrontFacing){ fragColor=vec4(vec3(0.010,0.009,0.009),1.); return; }
  float ax=abs(P.x), az=abs(P.z);
  vec3 albedo=vec3(0.03); float rough=0.5; float f0=0.04; float metal=0.; vec3 emis=vec3(0.); float aoG=1.; float clear=0.;
  vec3 N=Nw;
  if(uPart<0.5){
    if(vMat<0.5 && az>0.4 && P.y<0.7 && min(length(vec2(P.x-1.12,P.y-0.285)),length(vec2(P.x+1.18,P.y-0.285)))<0.372) discard;
    albedo=uPaint; rough=0.14; clear=1.;
    // zones
    float sill=smoothstep(0.40,0.34,P.y)*smoothstep(0.5,0.6,az)*step(ax,1.50);
    float bump=smoothstep(1.50,1.54,ax)*smoothstep(0.60,0.54,P.y);
    float blk=max(sill,bump);
    float bpil=step(abs(P.x+0.55),0.05)*step(0.88,P.y)*smoothstep(0.35,0.55,abs(No.z));
    blk=max(blk,bpil);
    // vitrage
    float yt=ytopF(P.x); float g=0.;
    float sideZ=smoothstep(0.35,0.55,abs(No.z));
    float gSide=sideZ*step(0.935,P.y)*step(P.y,yt-0.075)*step(-1.40,P.x)*step(P.x,0.34);
    float gWs=smoothstep(0.25,0.45,No.x)*step(0.10,P.x)*step(P.x,0.80)*step(0.90,P.y)*step(az,0.50);
    float gRw=smoothstep(0.25,0.45,-No.x)*step(P.x,-1.40)*step(0.98,P.y)*step(az,0.48);
    g=max(gSide*(1.-bpil),max(gWs,gRw));
    // lignes de portes
    float dl=0.;
    if(sideZ>0.5){ dl=max(max(1.-smoothstep(0.004,0.009,abs(P.x-0.38)),1.-smoothstep(0.004,0.009,abs(P.x+0.52))),1.-smoothstep(0.004,0.009,abs(P.x+1.34)))*step(0.37,P.y)*step(P.y,0.93); }
    // feux & calandre
    float head=0., tail=0., grille=0., plate=0.;
    if(No.x>0.15 && P.x>1.5){
      head=1.-smoothstep(-0.006,0.0,rr(vec2(az-0.50,P.y-0.668),vec2(0.17,0.068),0.045));
      grille=step(az,0.285)*step(0.47,P.y)*step(P.y,0.62);
      plate=1.-smoothstep(-0.004,0.0,rr(vec2(P.z,P.y-0.40),vec2(0.19,0.055),0.012));
    }
    if(No.x<-0.15 && P.x<-1.55){
      tail=1.-smoothstep(-0.006,0.0,rr(vec2(az-0.60,P.y-0.90),vec2(0.065,0.19),0.03));
      plate=1.-smoothstep(-0.004,0.0,rr(vec2(P.z,P.y-0.50),vec2(0.20,0.055),0.012));
    }
    if(vMat>0.5){ blk=0.; g=0.; dl=0.; head=0.; tail=0.; grille=0.; plate=0.; }
    albedo=mix(albedo,vec3(0.025,0.025,0.028),blk); rough=mix(rough,0.55,blk); clear=mix(clear,0.15,blk);
    albedo=mix(albedo,vec3(0.02),grille); 
    albedo=mix(albedo,vec3(0.72,0.70,0.62),plate); clear*=1.-plate;
    albedo*=1.-dl*0.85;
    if(No.y<-0.55){ albedo=vec3(0.035,0.03,0.028); rough=0.9; clear=0.; }
    // saleté / neige près du sol
    float dirt=smoothstep(0.55,0.2,P.y)*(0.5+0.5*vnoise(P.xz*7.+P.y*5.));
    albedo=mix(albedo,vec3(0.18,0.17,0.17),dirt*0.35*(1.-blk));
    // dégâts : normale facettée
    if(vDent>0.015){
      vec3 fn=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(fn,Nw)<0.) fn=-fn;
      float k=clamp(vDent*4.,0.,1.); N=normalize(mix(Nw,fn,k)); albedo*=mix(1.,0.55,k); rough=mix(rough,0.35,k);
      float sc=smoothstep(0.35,0.6,vnoise(vW.xz*40.+vW.y*40.)); albedo=mix(albedo,vec3(0.5,0.5,0.52),k*sc*0.6);
    }
    // éclairage
    float vis=sunVis(vW,Nw,0);
    float ndl=max(dot(N,uSun),0.);
    float ao=mix(0.30,1.,smoothstep(0.05,0.55,P.y))*mix(0.7,1.,smoothstep(0.0,0.2,az+0.2));
    vec3 amb=ambientL(N)*ao;
    vec3 col=albedo*(uSunCol*ndl*vis+amb);
    vec3 R=reflect(-V,N); float ndv=max(dot(N,V),0.);
    float F=f0+(1.-f0)*pow(1.-ndv,5.);
    vec3 env=skyBase(R); env=mix(env,env*vec3(0.8,0.85,1.0),0.2);
    col=col*(1.-F*clear)+env*F*(clear*1.0+0.2*(1.-clear));
    col+=sunSpec(N,V,max(rough,0.05),0.04,vis)*(0.5+clear*0.9);
    // vitres
    if(g>0.01){
      float Fg=0.05+0.95*pow(1.-ndv,4.);
      vec3 inside=vec3(0.020,0.022,0.026)*(0.6+0.8*smoothstep(0.9,1.5,P.y))+vec3(0.02,0.016,0.012)*smoothstep(0.5,-0.5,P.x);
      vec3 gcol=inside*(1.+uSunCol*0.04*vis)+skyBase(R)*Fg*0.95+sunSpec(N,V,0.03,0.05,vis)*1.2;
      if(uGlassBreak>0.){ float e; float c=vor(P.xy*vec2(11.,11.)+P.zz*9.,e); float line=1.-smoothstep(0.0,0.045,e); float haze=uGlassBreak*(0.45+0.3*hash12(floor(P.xy*11.+P.zz*9.)));
        gcol=mix(gcol,vec3(0.55,0.58,0.62)*(0.25+0.7*vis*ndl+0.4),haze*uGlassBreak*0.7); gcol+=vec3(0.9)*line*uGlassBreak*(0.15+0.6*vis); }
      col=mix(col,gcol,g);
    }
    // phares / feux (émissifs)
    col+=head*(vec3(1.0,0.86,0.62)*8.*uHead*(0.7+0.3*pow(ndv,2.)));
    col=mix(col,col*0.4+vec3(0.8,0.78,0.7)*0.4*smoothstep(0.1,0.0,abs(rr(vec2(az-0.50,P.y-0.668),vec2(0.17,0.068),0.045))-0.01)*0.0,0.0);
    col+=tail*vec3(1.0,0.04,0.02)*3.6*uTail;
    col=applyFog(col,vW);
    fragColor=vec4(col,1.); return;
  }
  // ---- roue ----
  float mid=floor(vMat+0.5);
  float ang=atan(P.y,P.x), r=length(P.xy);
  vec3 col; float vis=sunVis(vW,Nw,0); float ndv=max(dot(Nw,V),0.);
  float ao=mix(0.25,1.,smoothstep(-0.28,0.28,(vW.y-uPaint.y)));
  vec3 R=reflect(-V,Nw);
  if(mid==0.){ // pneu
    float tr=vnoise(vec2(ang*38.,P.z*70.)); float side=smoothstep(0.045,0.07,abs(P.z));
    albedo=vec3(0.030)*(0.7+0.6*mix(tr,vnoise(vec2(ang*3.,r*40.)),side));
    col=albedo*(uSunCol*max(dot(Nw,uSun),0.)*vis+ambientL(Nw)*ao)+sunSpec(Nw,V,0.55,0.04,vis)*0.35;
    float dirt=0.5*vnoise(vec2(ang*9.,r*30.)); col+=vec3(0.30,0.30,0.33)*dirt*0.06*(uSunCol.r*0.2*vis+0.15);
  } else if(mid==1.){ // jante
    float spokes=abs(fract(ang*5./TAU)-0.5)*2.;
    float sp=smoothstep(0.62,0.50,spokes*mix(1.6,0.8,smoothstep(0.05,0.17,r)));
    float hub=smoothstep(0.052,0.045,r), lip=smoothstep(0.158,0.165,r);
    float metalM=max(max(sp,hub),lip)*step(r,0.178);
    vec3 alb=mix(vec3(0.015),vec3(0.62,0.63,0.65),metalM);
    float F=0.55+0.45*pow(1.-ndv,5.);
    vec3 env=skyBase(R)*0.75+vec3(0.05);
    col=alb*(uSunCol*max(dot(Nw,uSun),0.)*vis*0.30+ambientL(Nw)*ao*0.7)+env*mix(0.02,F*0.75,metalM)*ao+sunSpec(Nw,V,0.30,0.5,vis)*metalM*0.6;
    col*=1.-smoothstep(0.165,0.18,r)*0.4;
  } else if(mid==2.){
    col=vec3(0.32,0.28,0.25)*(uSunCol*max(dot(Nw,uSun),0.)*vis*0.25+ambientL(Nw)*ao*0.5);
  } else col=vec3(0.006);
  col=applyFog(col,vW);
  fragColor=vec4(col,1.);
}`;

/* ---------- glissières ---------- */
const VS_RAIL = GL_HEAD + GL_CONST + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aMat; layout(location=3) in vec2 aTH;
uniform mat4 uVP; uniform vec4 uBreak; uniform vec4 uBreak2;
out vec3 vW; out vec3 vN; out float vMat; out float vH;
void main(){
  vec3 p=aPos; vec3 n=aNor; float th=aTH.x;
  float dth=th-uBreak.x; dth=mod(dth+PI,2.*PI)-PI;
  float w=exp(-pow(dth*R0/uBreak.z,2.))*uBreak.y;
  vec3 ur=vec3(cos(th),0.,sin(th));
  if(aMat<0.5){ // lisse
    float sag=exp(-pow(dth*R0/(uBreak.z*0.6),2.))*uBreak.y;
    p+=ur*(3.4*w); p.y-=0.9*sag*(0.5+0.5*sin(dth*R0*0.9)); p.y+=(aPos.y-roadYf(th)-0.64)*(-0.5*w);
    p+=vec3(-sin(th),0.,cos(th))*dth*R0*0.35*w;
  } else {
    float lean=1.25*w*(0.6+0.4*cos(dth*R0*1.3)); float hh=aTH.y+0.1; p+=ur*sin(lean)*hh; p.y-=(1.-cos(lean))*hh;
  }
  vW=p; vN=n; vMat=aMat; vH=aTH.y; gl_Position=uVP*vec4(p,1.);
}`;
const FS_RAIL = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_FS_OUT + `
in vec3 vW; in vec3 vN; in float vMat; in float vH;
void main(){
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  vec3 V=normalize(uCam-vW); float dist=length(uCam-vW);
  vec3 alb=vec3(0.50,0.52,0.54);
  float wear=vnoise(vW.xz*3.+vW.y*2.); alb*=0.8+0.4*wear;
  if(vMat>0.5){ alb=vec3(0.30,0.31,0.32); if(vH>0.60&&vH<0.80&&N.x*0.0==0.) alb=mix(alb,vec3(0.9,0.35,0.05),0.0); }
  float snow=smoothstep(0.55,0.9,N.y);
  alb=mix(alb,vec3(0.85,0.88,0.95),snow*0.85);
  float vis=sunVis(vW,N,0); float ndl=max(dot(N,uSun),0.);
  vec3 col=alb*(uSunCol*ndl*vis+ambientL(N)*0.8);
  vec3 R=reflect(-V,N); float ndv=max(dot(N,V),0.); float F=0.45+0.55*pow(1.-ndv,5.);
  col+=skyBase(R)*F*0.5*(1.-snow)+sunSpec(N,V,0.30,0.4,vis)*(1.-snow)*0.8;
  col=applyFog(col,vW);
  fragColor=vec4(col,1.);
}`;

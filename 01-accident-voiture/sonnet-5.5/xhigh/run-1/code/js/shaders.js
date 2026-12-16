'use strict';
/* ===== Tous les shaders (GLSL ES 3.0), écrits à la main ===== */
const GL_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
`;
const GL_CONST = `
const float R0=${W.R0.toFixed(1)}; const float Y0=${W.Y0.toFixed(1)};
const float ICE_TH=${W.thIce.toFixed(5)}; const float RAIL_TH=${W.thRail.toFixed(5)};
float roadR(float th){ return R0 + 14.*sin(2.*th+.7) + 6.*sin(4.*th+2.1); }
float roadYf(float th){ return Y0 + 2.2*sin(2.*th+1.0); }
const float PI=3.14159265; const float TAU=6.2831853;
`;
const GL_NOISE = `
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float hash13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 x){ vec2 p=floor(x), f=fract(x); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash12(p),hash12(p+vec2(1,0)),u.x), mix(hash12(p+vec2(0,1)),hash12(p+vec2(1,1)),u.x), u.y); }
vec3 noised(vec2 x){ vec2 p=floor(x), f=fract(x);
  vec2 u=f*f*f*(f*(f*6.-15.)+10.); vec2 du=30.*f*f*(f*(f-2.)+1.);
  float a=hash12(p), b=hash12(p+vec2(1,0)), c=hash12(p+vec2(0,1)), d=hash12(p+vec2(1,1));
  float k1=b-a, k2=c-a, k4=a-b-c+d;
  return vec3(a+k1*u.x+k2*u.y+k4*u.x*u.y, du*vec2(k1+k4*u.y, k2+k4*u.x)); }

vec4 noised3(vec3 x){
  vec3 p=floor(x), w=fract(x);
  vec3 u=w*w*w*(w*(w*6.-15.)+10.), du=30.*w*w*(w*(w-2.)+1.);
  float a=hash13(p), b=hash13(p+vec3(1,0,0)), c=hash13(p+vec3(0,1,0)), d=hash13(p+vec3(1,1,0)),
        e=hash13(p+vec3(0,0,1)), f=hash13(p+vec3(1,0,1)), g=hash13(p+vec3(0,1,1)), h=hash13(p+vec3(1,1,1));
  float k1=b-a, k2=c-a, k3=e-a, k4=a-b-c+d, k5=a-c-e+g, k6=a-b-e+f, k7=-a+b+c-d+e-f-g+h;
  return vec4(a+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z,
    du*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z, k2+k5*u.z+k4*u.x+k7*u.z*u.x, k3+k6*u.x+k5*u.y+k7*u.x*u.y));
}
float vnoise3(vec3 x){ return noised3(x).x; }

const mat3 M3R=mat3(0.00,0.80,0.60,-0.80,0.36,-0.48,-0.60,-0.48,0.64);
vec4 rockFbm(vec3 p, int oct){
  float a=0.5, sum=0., nrm=0.; vec3 g=vec3(0.); mat3 M=mat3(1.); float f=1.;
  for(int i=0;i<4;i++){
    if(i>=oct) break;
    vec4 n=noised3(p+vec3(float(i)*13.7,float(i)*5.1,float(i)*9.3));
    sum+=a*n.x; nrm+=a; g+=a*(n.yzw*M);
    mat3 R=M3R*2.01; p=R*p; M=R*M; a*=0.5;
  }
  return vec4(sum/nrm, g/nrm);
}
const mat2 ROT=mat2(0.809,0.5878,-0.5878,0.809);
float fbm4(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=ROT*p*2.03+vec2(17.1,9.2); a*=.5; } return s/.9375; }
float fbm3(vec2 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*vnoise(p); p=ROT*p*2.03+vec2(17.1,9.2); a*=.5; } return s/.875; }
`;
const GL_LIGHT = `
uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uTime;
uniform sampler2DShadow uShadow; uniform mat4 uShadowVP; uniform float uShadowRes;
uniform sampler2D uBake; uniform float uBakeHalf;
uniform float uHaze;
vec3 skyBase(vec3 rd){
  float y=rd.y, mu=dot(rd,uSun); float yy=clamp(y,0.,1.);
  vec3 zen=vec3(0.045,0.10,0.27), hi=vec3(0.17,0.30,0.58), hor=vec3(0.92,0.58,0.50), hor2=vec3(0.52,0.46,0.66);
  float sunSide=smoothstep(-0.35,0.85,mu);
  vec3 horC=mix(hor2,vec3(1.0,0.60,0.34),sunSide);
  vec3 col=mix(horC,hi,smoothstep(0.0,0.26,yy)); col=mix(col,zen,smoothstep(0.14,0.95,yy));
  float g=max(mu,0.);
  col+=uSunCol*(0.012*pow(g,3.)+0.055*pow(g,20.)+0.30*pow(g,180.));
  col*=1.+0.45*exp(-yy*12.)*sunSide;
  vec3 below=mix(horC,vec3(0.60,0.52,0.58),0.45)*0.85;
  return mix(col,below,smoothstep(0.0,-0.10,y));
}
vec3 skyCol(vec3 rd){ vec3 c=skyBase(rd); float mu=dot(rd,uSun); c+=uSunCol*14.*smoothstep(0.99988,0.99996,mu); return c; }
vec3 fogCol(vec3 rd){ vec3 r=normalize(vec3(rd.x,max(rd.y,0.)*0.35+0.015,rd.z)); return skyBase(r)*0.92; }
float fogOpt(vec3 ro, vec3 P){
  vec3 d=P-ro; float dist=length(d); float k=1./85.; float y0=ro.y, y1=P.y, dy=y1-y0; float integ;
  if(abs(dy*k)<1e-3) integ=exp(-k*y0)*dist; else integ=(exp(-k*y0)-exp(-k*y1))/(k*dy)*dist;
  return (0.0016*integ + 0.000040*dist)*uHaze;
}
vec3 applyFog(vec3 c, vec3 P){
  vec3 d=P-uCam; float dist=length(d); vec3 rd=d/max(dist,1e-3);
  float f=1.-exp(-fogOpt(uCam,P));
  float mu=max(dot(rd,uSun),0.);
  vec3 fc=fogCol(rd)*(1.+0.6*pow(mu,6.));
  return mix(c,fc,f);
}
vec3 ambientL(vec3 N){
  vec3 sky=vec3(0.26,0.38,0.70)*0.62, grd=vec3(0.62,0.50,0.48)*0.34;
  return mix(grd,sky,N.y*0.5+0.5);
}
float shadowPCF(vec3 P, vec3 N, out float fade){
  vec4 sp=uShadowVP*vec4(P+N*0.05,1.); vec3 c=sp.xyz/sp.w*0.5+0.5;
  fade=smoothstep(0.0,0.07,min(min(c.x,1.-c.x),min(c.y,1.-c.y)))*step(c.z,1.0);
  if(fade<=0.) return 1.;
  float ts=1./uShadowRes, s=0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) s+=texture(uShadow, vec3(c.xy+vec2(float(i),float(j))*ts, c.z-0.0006));
  return s/9.;
}
float bakedVis(vec3 P, int ch){
  vec2 uv=P.xz/(2.*uBakeHalf)+.5; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 1.;
  vec3 b=texture(uBake,uv).rgb; return ch==0?b.r:b.g;
}
float sunVis(vec3 P, vec3 N, int ch){
  float fade; float sm=shadowPCF(P,N,fade);
  return min(bakedVis(P,ch), mix(1.,sm,fade));
}
float ggxD(float ndh,float r){ float a=r*r,a2=a*a; float d=ndh*ndh*(a2-1.)+1.; return a2/(PI*d*d+1e-6); }
float smithG1(float x,float r){ float k=r*r*0.5; return x/(x*(1.-k)+k+1e-5); }
vec3 sunSpec(vec3 N, vec3 V, float rough, float f0, float vis){
  float ndl=max(dot(N,uSun),0.), ndv=max(dot(N,V),1e-3); vec3 H=normalize(V+uSun);
  float ndh=max(dot(N,H),0.), vdh=max(dot(V,H),0.);
  float F=f0+(1.-f0)*pow(1.-vdh,5.);
  return uSunCol*(ggxD(ndh,rough)*F*smithG1(ndl,rough)*smithG1(ndv,rough)*0.25/ndv)*vis;
}
`;
const GL_FS_OUT = `layout(location=0) out vec4 fragColor;`;

/* ------- plein écran ------- */
const VS_FULL = GL_HEAD + `
out vec2 vUv; out vec2 vNdc;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv=p; vNdc=p*2.-1.; gl_Position=vec4(vNdc,1.,1.); }`;
const VS_FULL0 = GL_HEAD + `
out vec2 vUv; out vec2 vNdc;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv=p; vNdc=p*2.-1.; gl_Position=vec4(vNdc,0.,1.); }`;

/* ------- ciel ------- */
const FS_SKY = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_FS_OUT + `
in vec2 vNdc; uniform mat4 uInvVP;
vec3 cirrus(vec3 rd){
  if(rd.y<0.03) return vec3(0.);
  vec2 q=rd.xz/(rd.y+0.18);
  float n=fbm4(q*vec2(0.55,2.6)+vec2(3.,1.)+vec2(uTime*0.002,0.));
  float n2=fbm3(q*vec2(1.3,6.5)+vec2(9.,4.));
  float c=smoothstep(0.50,0.80,n*0.8+n2*0.35)*smoothstep(0.03,0.22,rd.y)*(1.-smoothstep(0.55,0.95,rd.y));
  float mu=dot(rd,uSun);
  vec3 lit=mix(vec3(0.45,0.50,0.85)*0.55, vec3(1.0,0.60,0.42)*1.5, smoothstep(-0.4,0.85,mu));
  return lit*c*0.65;
}
void main(){
  vec4 w=uInvVP*vec4(vNdc,1.,1.); vec3 rd=normalize(w.xyz/w.w-uCam);
  vec3 c=skyCol(rd)+cirrus(rd);
  fragColor=vec4(c,1.);
}`;

/* ------- profondeur seule (ombres) ------- */
const VS_DEPTH_TERRAIN = GL_HEAD + `layout(location=0) in vec3 aPos; uniform mat4 uVP; void main(){ gl_Position=uVP*vec4(aPos,1.); }`;
const FS_DEPTH = GL_HEAD + `layout(location=0) out vec4 o; void main(){ o=vec4(1.); }`;

/* ------- relief ------- */
const VS_TERRAIN = GL_HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
uniform mat4 uVP; out vec3 vP; out vec3 vN;
void main(){ vP=aPos; vN=aNor; gl_Position=uVP*vec4(aPos,1.); }`;

const FS_TERRAIN = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_FS_OUT + `
in vec3 vP; in vec3 vN;
uniform vec4 uCarBox; uniform vec4 uCarFwd; // xz du centre, rayon ; dir
uniform vec4 uGlow;
void main(){
  vec3 P=vP; vec3 Ng=normalize(vN);
  vec3 toCam=uCam-P; float dist=length(toCam); vec3 V=toCam/dist;
  float rho=length(P.xz), th=atan(P.z,P.x);
  float Rr=roadR(th), s=Rr-rho;
  float wB=smoothstep(900.,70.,dist), wC=smoothstep(30.,4.,dist);
  vec2 q=P.xz;
  vec3 Pa=P*vec3(1.,1.25,1.);
  vec4 nA=rockFbm(Pa*0.050+vec3(5.1,2.7,1.9),4); nA.yzw*=0.050;
  vec4 nB=rockFbm(Pa*0.55+vec3(11.3,7.9,2.2),3); nB.yzw*=0.55;
  vec4 nC=vec4(0.5,0.,0.,0.);
  if(wC>0.){ nC=rockFbm(Pa*4.0+vec3(1.3,4.4,9.1),2); nC.yzw*=4.0; }
  vec3 Pr=vec3(P.x*0.80-P.z*0.60, P.y, P.x*0.60+P.z*0.80);
  vec4 vz=noised3(P*vec3(0.075,0.010,0.075)+vec3(3.1,1.3,7.7));   // coulées verticales
  vec4 vz2=noised3(Pr*vec3(0.19,0.026,0.19)+vec3(9.1,4.3,2.7));
  float streak=vz.x*0.62+vz2.x*0.38;
  float mott=fbm3(q*0.021+3.7)*0.35+nA.x*0.65;
  float strat=clamp(0.5+(streak-0.5)*1.6+(nA.x-0.5)*0.8+(nB.x-0.5)*0.45,0.,1.);
  float alt=smoothstep(60.,380.,P.y);
  float slopeN=Ng.y;
  float wBn=smoothstep(800.,120.,dist);
  float snow=smoothstep(0.29,0.47,slopeN+(strat-0.5)*0.55+(nB.x-0.5)*0.38*mix(0.3,1.,wBn)+(nC.x-0.5)*0.2*wC+alt*0.30);
  float crev=smoothstep(0.22,0.58,mix(0.5,nB.x,mix(0.35,1.,wBn))*0.7+nA.x*0.3);
  vec3 rock=mix(vec3(0.040,0.044,0.056),vec3(0.165,0.160,0.170),smoothstep(0.25,0.75,strat))*(0.35+0.95*crev)*(0.85+0.3*nC.x);
  vec3 snowC=vec3(0.80,0.84,0.93);
  vec3 alb=mix(rock,snowC,snow);
  vec3 gr=(nA.yzw*9.+nB.yzw*1.3*wB+nC.yzw*0.12*wC);
  vec3 N=normalize(Ng-(gr-Ng*dot(gr,Ng))*mix(0.45,1.0,snow));
  float rough=mix(0.85,0.55,snow); float gloss=0.; float f0=0.03;
  float sp=0.;
  // ---- route ----
  float aRoad=1.-smoothstep(3.52,3.68,abs(s));
  float aShoulder=1.-smoothstep(3.7,5.0,abs(s));
  if(aShoulder>0.001){
    float inLane=abs(abs(s)-1.75);
    float trackZone=exp(-pow(inLane/0.85,2.));
    float edgeSnow=smoothstep(2.3,3.7,abs(s));
    float dust=smoothstep(0.50,0.85,nA.x*0.45+mott*0.65+edgeSnow*0.55-trackZone*0.65+(nB.x-0.5)*0.25);
    vec3 asph=vec3(0.052,0.052,0.058)*(0.75+0.5*nB.x)*mix(1.,0.55,trackZone);
    // marquages
    float dash=step(fract(th*Rr/10.),0.42);
    float cl=(1.-smoothstep(0.07,0.11,abs(s)))*dash;
    float el=(1.-smoothstep(0.06,0.10,abs(abs(s)-3.28)));
    vec3 paint=vec3(0.75,0.74,0.70);
    asph=mix(asph,paint,(cl+el)*0.8*(1.-dust*0.9));
    vec3 roadC=mix(asph,snowC*0.95,dust);
    // verglas
    float dth=(th-ICE_TH)*Rr; float nIce=fbm3(q*0.5+vec2(31.,7.));
    float aIce=(1.-smoothstep(${W.iceHalf-6}.,${W.iceHalf}.,abs(dth)+7.*(nIce-0.5)))*smoothstep(-3.45,-2.9,s)*(1.-smoothstep(0.15,1.0,s));
    aIce*=(1.-dust*0.8);
    float frost=aIce*(1.-aIce)*4.*smoothstep(0.35,0.7,nB.x);
    roadC=mix(roadC,vec3(0.010,0.012,0.016),aIce);
    roadC=mix(roadC,vec3(0.7,0.78,0.9),frost*0.5);
    alb=mix(alb,roadC,aRoad);
    gloss=aRoad*max(aIce,0.12*(1.-dust)*trackZone);
    rough=mix(rough,mix(0.55,0.035,aIce/(aIce+0.001)),aRoad);
    N=normalize(mix(N,Ng+vec3(-nB.y,0.,-nB.w)*0.02*wB,aRoad*0.9));
    f0=mix(f0,0.04,aRoad);
    snow*=1.-aRoad*(1.-dust);
    sp=aRoad*(1.-dust);
  }
  // ---- éclairage ----
  float vis=sunVis(P,Ng,0);
  float ndl=max(dot(N,uSun),0.);
  // ombre de contact sous la voiture
  float ao=1.;
  { vec2 d=P.xz-uCarBox.xy; float along=dot(d,uCarFwd.xy), side=dot(d,vec2(-uCarFwd.y,uCarFwd.x));
    vec2 e=max(abs(vec2(along,side))-vec2(1.55,0.68),0.); float dd=length(e);
    float h=max(P.y-uCarBox.z,0.); ao=1.-0.75*(1.-smoothstep(0.0,0.9,dd))*(1.-smoothstep(0.5,2.0,h))*uCarBox.w; }
  vec3 amb=ambientL(N)*ao;
  vec3 col=alb*(uSunCol*ndl*vis+amb);
  // subsurface de la neige
  col+=snow*alb*uSunCol*0.045*vis*pow(1.-max(dot(N,V),0.),2.);
  // paillettes
  float cellSz=max(0.02,dist*0.0014);
  vec3 cell=floor(vec3(P.x,P.y*0.7,P.z)/cellSz);
  float h1=hash13(cell); 
  vec3 rn=normalize(vec3(hash13(cell+7.1),hash13(cell+13.7),hash13(cell+23.9))*2.-1.);
  float glint=pow(max(dot(rn,normalize(V+uSun)),0.),420.)*step(0.86,h1);
  col+=uSunCol*glint*(snow*(1.-aRoad)+sp*0.0)*7.0*vis*smoothstep(0.02,0.12,uSun.y+ndl*0.0);
  // reflet (glace / asphalte mouillé)
  if(gloss>0.002){
    vec3 R=reflect(-V,N); float ndv=max(dot(N,V),0.);
    float F=0.04+0.96*pow(1.-ndv,5.);
    vec3 env=skyBase(R)*(1.+0.0);
    col=mix(col,col*0.3,gloss*0.5)+env*F*gloss*1.1;
    col+=sunSpec(N,V,max(rough,0.04),0.04,vis)*gloss*1.5;
  }
  col+=sunSpec(N,V,0.5,0.03,vis)*0.15*(1.-aRoad*0.5)*snow;
  col=applyFog(col,P);
  fragColor=vec4(col,1.);
}`;

/* ------- mer de nuages ------- */
const GL_CLOUDH = `
uniform float uCloudY;
vec3 cloudHD(vec2 q, int oct){
  float h=0., a=1.; vec2 g=vec2(0.);
  vec3 s0=noised(q*(1./1700.)+vec2(3.3,9.1));   // grande ondulation
  h+=(s0.x-0.5)*40.; g+=s0.yz*40./1700.;
  mat2 M=mat2(1.,0.,0.,1.); vec2 p=q/230.;
  for(int i=0;i<8;i++){
    if(i>=oct) break;
    vec3 n=noised(p+vec2(float(i)*7.31,float(i)*3.17)); float v=n.x*2.-1.;
    float sv=sqrt(v*v+0.05);
    h+=a*sv*20.; g+=a*(v/sv)*2.*(n.yz*M)*(1./230.)*20.;
    mat2 R2=ROT*2.12; p=R2*p; M=R2*M; a*=0.43;
  }
  return vec3(h-6.,g);
}`;
const VS_CLOUD = GL_HEAD + GL_NOISE + GL_CLOUDH + `
layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform int uOct; out vec3 vP;
void main(){ vec3 P=vec3(aPos.x,uCloudY+cloudHD(aPos.xz,uOct).x,aPos.z); vP=P; gl_Position=uVP*vec4(P,1.); }`;
const FS_CLOUD = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_CLOUDH + GL_FS_OUT + `
in vec3 vP; uniform sampler2D uDepth; uniform mat4 uInvVP; uniform vec2 uRes;
uniform vec4 uGlow; uniform vec4 uGlow2;
void main(){
  vec3 P=vP; vec3 toCam=uCam-P; float dist=length(toCam); vec3 V=toCam/dist; vec3 rd=-V;
  // épaisseur traversée → opacité (test précoce)
  vec2 suv=gl_FragCoord.xy/uRes; float d=texture(uDepth,suv).r;
  float sceneDist=1e6;
  if(d<0.99999){ vec4 w=uInvVP*vec4(suv*2.-1.,d*2.-1.,1.); sceneDist=length(w.xyz/w.w-uCam); }
  if(sceneDist<dist-0.15) discard;
  float lodF=1.-smoothstep(500.,2600.,dist);
  int oct=dist<120.?7:(dist<600.?5:4);
  vec3 hd=cloudHD(P.xz,oct);
  vec3 N=normalize(vec3(-hd.y*1.6,1.,-hd.z*1.6));
  vec2 sh=normalize(uSun.xz); float slope=uSun.y/length(uSun.xz);
  float selfS=1.; float h0=hd.x;
  if(lodF>0.01){
    for(int k=1;k<=4;k++){
      float t=3.5*pow(2.3,float(k-1));
      float hk=cloudHD(P.xz+sh*t,3).x-h0;
      selfS=min(selfS,clamp(1.-(hk-slope*t)*0.06/(1.+t*0.02),0.,1.));
    }
    selfS=mix(1.,selfS,lodF);
  }
  float vis=bakedVis(P,1)*selfS;
  float ndl=dot(N,uSun);
  float wrap=clamp((ndl+0.55)/1.55,0.,1.);
  vec3 sunL=uSunCol*wrap*wrap*vis;
  float mu=max(dot(rd,uSun),0.);
  vec3 amb=vec3(0.36,0.43,0.72)*1.25*(0.60+0.40*N.y)*(0.62+0.38*smoothstep(-16.,9.,h0));
  // lueur de diffusion (le bas des bourgeonnements s'éclaire par dessous)
  vec3 sss=uSunCol*0.16*(1.-vis*0.4)*clamp(0.6-0.5*ndl,0.,1.)*vec3(1.0,0.75,0.7);
  vec3 alb=vec3(0.96,0.95,0.98);
  float gsh=1.-uGlow2.w*smoothstep(uGlow2.z,uGlow2.z*0.12,length(P.xz-uGlow2.xy));
  vec3 col=alb*(sunL*gsh+amb*(1.-0.38*(1.-gsh)))+sss*gsh+uSunCol*0.35*pow(mu,5.)*vis*0.25*gsh;
  // lueur des phares sous les nuages
  { vec3 gc=uGlow.xyz; float I=uGlow.w; if(I>0.001){ vec3 dd=gc-P; float d2=dot(dd,dd); float dep=max(P.y-gc.y,0.);
      col+=vec3(1.0,0.30,0.07)*I*0.7*exp(-d2/(2.*24.*24.))*exp(-dep*0.03)+vec3(1.0,0.36,0.1)*I*0.12*exp(-d2/(2.*70.*70.)); } }
  float thick=sceneDist-dist;
  float alpha=1.-exp(-thick*0.16);
  // lueur vue à travers la couche
  { vec3 gc=uGlow.xyz; float I=uGlow.w; if(I>0.001){
      float tc=clamp(dot(gc-P,rd),0.,sceneDist);
      vec3 cp=P+rd*tc; float q2=dot(gc-cp,gc-cp);
      col+=vec3(1.0,0.34,0.08)*I*0.7*exp(-q2/(2.*8.*8.))*exp(-tc*0.012); } }
  col=applyFog(col,P);
  fragColor=vec4(col*alpha,alpha);
}`;


/* ------- post-traitement ------- */
const FS_COPY = GL_HEAD + `uniform sampler2D uTex; uniform float uW; in vec2 vUv; layout(location=0) out vec4 o;
void main(){ o=texture(uTex,vUv)*uW; }`;
const FS_DOWN = GL_HEAD + `uniform sampler2D uTex; uniform vec2 uTexel; uniform int uFirst; in vec2 vUv; layout(location=0) out vec4 o;
float kw(vec3 c){ return 1./(1.+dot(c,vec3(0.2126,0.7152,0.0722))); }
void main(){
  vec2 t=uTexel;
  vec3 a=texture(uTex,vUv+t*vec2(-2,-2)).rgb, b=texture(uTex,vUv+t*vec2(0,-2)).rgb, c=texture(uTex,vUv+t*vec2(2,-2)).rgb;
  vec3 d=texture(uTex,vUv+t*vec2(-2,0)).rgb, e=texture(uTex,vUv).rgb, f=texture(uTex,vUv+t*vec2(2,0)).rgb;
  vec3 g=texture(uTex,vUv+t*vec2(-2,2)).rgb, h=texture(uTex,vUv+t*vec2(0,2)).rgb, i=texture(uTex,vUv+t*vec2(2,2)).rgb;
  vec3 j=texture(uTex,vUv+t*vec2(-1,-1)).rgb, k=texture(uTex,vUv+t*vec2(1,-1)).rgb, l=texture(uTex,vUv+t*vec2(-1,1)).rgb, m=texture(uTex,vUv+t*vec2(1,1)).rgb;
  vec3 r;
  if(uFirst==1){
    vec3 g0=(a+b+d+e)*0.25, g1=(b+c+e+f)*0.25, g2=(d+e+g+h)*0.25, g3=(e+f+h+i)*0.25, g4=(j+k+l+m)*0.25;
    r=g0*0.125*kw(g0)+g1*0.125*kw(g1)+g2*0.125*kw(g2)+g3*0.125*kw(g3)+g4*0.5*kw(g4);
    r/=(0.125*(kw(g0)+kw(g1)+kw(g2)+kw(g3))+0.5*kw(g4));
    float l0=dot(r,vec3(0.2126,0.7152,0.0722)); r*=smoothstep(0.7,2.2,l0)*0.9+0.1*smoothstep(0.2,0.7,l0);
  } else r=e*0.125+(a+c+g+i)*0.03125+(b+d+f+h)*0.0625+(j+k+l+m)*0.125;
  o=vec4(r,1.);
}`;
const FS_UP = GL_HEAD + `uniform sampler2D uTex; uniform sampler2D uPrev; uniform vec2 uTexel; uniform float uMix; in vec2 vUv; layout(location=0) out vec4 o;
void main(){
  vec2 t=uTexel;
  vec3 s=texture(uTex,vUv+t*vec2(-1,-1)).rgb+texture(uTex,vUv+t*vec2(1,-1)).rgb+texture(uTex,vUv+t*vec2(-1,1)).rgb+texture(uTex,vUv+t*vec2(1,1)).rgb;
  s+=2.*(texture(uTex,vUv+t*vec2(0,-1)).rgb+texture(uTex,vUv+t*vec2(0,1)).rgb+texture(uTex,vUv+t*vec2(-1,0)).rgb+texture(uTex,vUv+t*vec2(1,0)).rgb);
  s+=4.*texture(uTex,vUv).rgb; s/=16.;
  o=vec4(s*uMix+texture(uPrev,vUv).rgb,1.);
}`;
const FS_DOF = GL_HEAD + `uniform sampler2D uTex; uniform sampler2D uDepth; uniform vec2 uRes; uniform float uNear,uFar,uFocus,uFocalMm,uFstop,uMaxCoc; in vec2 vUv; layout(location=0) out vec4 o;
float linZ(float d){ return 2.*uNear*uFar/(uFar+uNear-(2.*d-1.)*(uFar-uNear)); }
float cocOf(float d){ float z=d>=0.99999?uFar:linZ(d); float f=uFocalMm*0.001; float S=uFocus;
  float c=(f*f/(uFstop*(S-f)))*abs(z-S)/z; return min(c/0.036*uRes.x*0.5, uMaxCoc); }
void main(){
  float d0=texture(uDepth,vUv).r; float c0=cocOf(d0);
  vec3 base=texture(uTex,vUv).rgb;
  if(c0<0.6){ // peut quand même recevoir le flou d'avant-plan
  }
  vec3 acc=vec3(0.); float wsum=0.;
  const int N=40; float ga=2.39996;
  float rmax=max(c0,0.);
  // gather large : on cherche aussi les pixels d'avant-plan flous
  float R=uMaxCoc;
  bool any=false;
  for(int i=0;i<N;i++){
    float fi=float(i)+0.5; float r=sqrt(fi/float(N)); float a=fi*ga;
    vec2 off=vec2(cos(a),sin(a))*r;
    float ri=r*R;
    vec2 uv=vUv+off*R/uRes;
    float d=texture(uDepth,uv).r; float c=cocOf(d);
    float zc=d>=0.99999?uFar:linZ(d), z0=d0>=0.99999?uFar:linZ(d0);
    float inFront=step(zc,z0+0.0);
    float cEff=mix(min(c,c0*1.0+0.0),c,inFront);
    float w=smoothstep(ri-1.0,ri+0.5,cEff);
    vec3 col=min(texture(uTex,uv).rgb,vec3(40.));
    w*=1.+0.02*dot(col,vec3(0.33));
    acc+=col*w; wsum+=w;
  }
  vec3 blur=wsum>0.?acc/wsum:base;
  float mixv=smoothstep(0.3,1.5,max(c0,wsum/float(N)*R*0.0));
  // si le pixel est net mais entouré de flou d'avant-plan, wsum capte la contribution
  float fgMix=clamp(wsum/float(N)*1.0,0.,1.);
  float m=max(smoothstep(0.4,1.6,c0), (c0<0.4)? smoothstep(0.02,0.25,fgMix)*step(1.0,R) *0.0:0.);
  o=vec4(mix(base,blur,m),1.);
}`;
const FS_GOD = GL_HEAD + `uniform sampler2D uTex; uniform sampler2D uDepth; uniform vec2 uSun; uniform float uDecay; in vec2 vUv; layout(location=0) out vec4 o;
void main(){
  vec2 d=(uSun-vUv); float len=length(d); const int N=48; vec2 stp=d/float(N)*1.0; vec2 p=vUv; float w=1.; vec3 acc=vec3(0.);
  float jit=fract(sin(dot(vUv,vec2(12.9898,78.233)))*43758.5453);
  p+=stp*jit;
  for(int i=0;i<N;i++){
    vec3 c=texture(uTex,p).rgb; float dp=texture(uDepth,p).r; float sky=step(0.99999,dp);
    float l=dot(c,vec3(0.2126,0.7152,0.0722));
    acc+=c*sky*smoothstep(1.5,6.,l)*w; w*=uDecay; p+=stp;
  }
  o=vec4(acc/float(N),1.);
}`;
const FS_COMPOSE = GL_HEAD + `
uniform sampler2D uTex; uniform sampler2D uBloom; uniform sampler2D uGod; uniform sampler2D uDepth;
uniform vec2 uOut; uniform vec2 uAct; uniform float uExposure, uFade, uFrame, uBloomAmt, uGodAmt, uGrain, uVig;
uniform vec2 uSunUv; uniform float uFlare; uniform float uAspect;
uniform vec3 uTintLo, uTintHi; uniform float uSat, uContrast;
in vec2 vUv; layout(location=0) out vec4 o;
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.); }
float sunVisF(){
  if(uFlare<=0.) return 0.;
  float v=0.; float cnt=0.;
  for(int i=0;i<12;i++){ float a=float(i)*0.5236; float r=(i%2==0)?0.006:0.016; vec2 p=uSunUv+vec2(cos(a)*r/uAspect*1.0,sin(a)*r); 
    float inside=step(0.,p.x)*step(p.x,1.)*step(0.,p.y)*step(p.y,1.); float d=texture(uDepth,p).r; v+=step(0.99999,d)*inside; cnt+=1.; }
  float e=smoothstep(-0.25,0.0,min(min(uSunUv.x,1.-uSunUv.x),min(uSunUv.y,1.-uSunUv.y)));
  return v/cnt*e;
}
vec3 flare(vec2 uv){
  float uSunVis=sunVisF();
  vec2 c=vec2(0.5); vec2 sp=uSunUv; vec2 asp=vec2(uAspect,1.);
  vec3 f=vec3(0.);
  vec2 dv=(uv-sp)*asp;
  // traînée anamorphique
  float streak=exp(-abs(dv.y)*120.)*exp(-abs(dv.x)*2.2);
  f+=vec3(0.35,0.55,1.0)*streak*0.9;
  float halo=exp(-length(dv)*7.);
  f+=vec3(1.0,0.62,0.35)*halo*0.35;
  // fantômes le long de l'axe soleil → centre
  for(int i=0;i<6;i++){
    float k=float(i)-1.5; float t=0.55+k*0.42;
    vec2 gp=sp+(c-sp)*(t*2.0-0.2*float(i));
    float r=0.035+0.02*float(i%3);
    float d=length((uv-gp)*asp);
    float disc=smoothstep(r,r*0.72,d)*0.5+smoothstep(r*1.25,r*0.9,d)*0.25;
    vec3 tint=i%2==0?vec3(0.4,0.8,1.0):vec3(1.0,0.5,0.3);
    f+=tint*disc*0.10/(1.+float(i)*0.2);
  }
  float ring=smoothstep(0.012,0.0,abs(length((uv-(c+(c-sp)*0.9))*asp)-0.22));
  f+=vec3(0.5,0.7,1.0)*ring*0.12;
  return f*uFlare*uSunVis;
}
void main(){
  vec2 px=gl_FragCoord.xy; float off=(uOut.y-uAct.y)*0.5;
  vec2 a=(px-vec2(0.,off))/uAct;
  if(a.y<0.||a.y>1.){ o=vec4(0.,0.,0.,1.); return; }
  vec2 uv=a;
  vec2 cc=uv-0.5; float r2=dot(cc*vec2(uAspect,1.),cc*vec2(uAspect,1.));
  // aberration chromatique légère
  vec2 ca=cc*r2*0.0035;
  vec3 col=vec3(texture(uTex,uv+ca).r,texture(uTex,uv).g,texture(uTex,uv-ca).b);
  vec3 bl=texture(uBloom,uv).rgb;
  col+=bl*uBloomAmt;
  col+=texture(uGod,uv).rgb*uGodAmt;
  col+=flare(uv)*(0.6+0.4*(1.-r2));
  col*=uExposure;
  vec3 t=aces(col);
  float l=dot(t,vec3(0.2126,0.7152,0.0722));
  t=mix(vec3(l),t,uSat);
  t=mix(t*uTintLo*1.0, t*uTintHi, smoothstep(0.05,0.75,l));
  t=pow(t,vec3(uContrast)); t=t*(1.-0.0)+0.0;
  t=mix(t,t*t*(3.-2.*t),0.25);
  float vig=1.-uVig*r2*1.6; t*=clamp(vig,0.,1.);
  // grain
  float n=(h12(gl_FragCoord.xy+uFrame*17.31)+h12(gl_FragCoord.xy*1.37+uFrame*5.77)-1.);
  t+=n*uGrain*(0.35+0.65*(1.-abs(l-0.45)*1.4));
  t=pow(max(t,0.),vec3(1./2.2));
  float dth=(h12(gl_FragCoord.xy*0.73+uFrame*3.1)-0.5)/255.;
  t=t*uFade+dth;
  o=vec4(clamp(t,0.,1.),1.);
}`;

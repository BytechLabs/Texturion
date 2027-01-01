// Millimetres. +X along the handle, +Y up, +Z towards the camera.
// The baked shell and the spring share one program and one indexed mesh.
import type { Pose } from "./motion";
import { matrix, restingAngle, rotatePoint } from "./motion";

const vertex = `#version 300 es
precision highp float;
uniform mat3 turn;
uniform vec2 size,center;
uniform vec3 view;
uniform float handed;
in vec3 xyz,normal;
in float kind,occlusion;
out vec3 p,n,world;
flat out int mat;
out float ao;

// Wrap a wire around a cubic running from the socket to a point above
// the masthead. Both the point and its tangent follow the handset.
void coil(){
  float t=p.x;
  float u=1.-t;
  vec3 a=turn*vec3(-131.6,0.,-9.56);
  vec3 b=a+turn*vec3(-44.6,0.,-5.84);
  vec3 c=handed>0.?vec3(-13.,210.,-26.):vec3(-98.,176.,-19.);
  vec3 d=handed>0.?vec3(-15.,369.,0.):vec3(-4.,316.,-16.);
  vec3 e=mix(mix(a,b,t),mix(b,c,t),t);
  vec3 f=mix(mix(b,c,t),mix(c,d,t),t);
  vec3 axis=normalize(f-e);
  vec3 side=normalize(vec3(axis.y,-axis.x,0.));
  vec3 top=cross(axis,side);
  vec3 radial=p.y*side+p.z*top;
  float radius=8.15*smoothstep(0.,.102,t);
  vec3 tangent=normalize(axis+radius*.91*(p.y*top-p.z*side));
  n=normal.x*radial+normal.y*cross(tangent,radial);
  ao=.68+.32*normal.x;
  world=mix(e,f,t)+radius*radial+n*2.44;
}
void main(){
  mat=int(kind);
  ao=occlusion;
  p=xyz;
  if(mat==6)coil();
  else {world=turn*p;n=turn*normal;}
  float w = 1. - world.z/view.z;
  gl_Position = vec4((world.xy+center*w)*2./size,-world.z/560.,w);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 p;
in vec3 n;
in vec3 world;
flat in int mat;
in float ao;
uniform vec3 view;
const vec3 color=vec3(.78,.985,.091);
uniform vec3 cord;
const float finish=.195;
uniform float handed;
uniform sampler2D label;
out vec4 c;

float sat(float f){return clamp(f,0.,1.);}
float rnd(vec3 p){
 p=fract(p*vec3(.1031,.103,.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.x+p.y)*p.z);
}
float area(vec3 r,vec3 d,vec3 axis,vec2 size,float soften){
  vec3 side = normalize(cross(axis,d));
  vec3 top=cross(d,side);
  vec2 q=abs(vec2(dot(r,side),dot(r,top))/max(.0001,dot(r,d)))-size;
  return 1.-smoothstep(-soften,soften,max(q.x,q.y));
}
float ring(vec2 v,float R,float count,float angle){
  float a=atan(v.y,v.x)+angle;
  float w=6.2831853/count;
  a=mod(a+w*.5,w)-w*.5;
  return length(length(v)*vec2(cos(a),sin(a))-vec2(R,0));
}
void main(){
  vec3 N=normalize(n);
  vec3 V=normalize(view-world);
  float occ=ao;
  float tone=1.;
  vec3 albedo=color;
  bool metal=mat==4;
  bool rubber=mat==5||mat==6;
  float f=finish;
  float noise=rnd(floor(gl_FragCoord.xyy)+17.);
  if(mat==2){albedo=vec3(.085,.089,.044);f=.38;}
  if(rubber){albedo=cord;f=.26;}
  if(metal){albedo=vec3(.32,.33,.28);f=.069;}
  if(mat==3){
    vec2 v=vec2(.942754*(abs(p.x)-81.5)+.333487*(p.z-1.),p.y);
    float d=length(v);
    float dist=min(min(d,ring(v,3.12,6.,.45)), min(ring(v,6.25,12.,.38),min(ring(v,9.36,18.,.34),ring(v,12.49,24.,.24))));
    float scale=max(.01,fwidth(v.x)+fwidth(v.y))*.37;
    float hole=smoothstep(.85-scale,.915+scale,dist);
    float edge=smoothstep(.86-scale,1.18+scale,dist);
    vec2 g=vec2(dFdx(dist),dFdy(dist));
    tone=hole*mix(1.23,1.,edge);
    occ*=.94+.06*smoothstep(.0,1.,dist);
    N=normalize(N-vec3(g.x,g.y,0.)*1.25*hole*(1.-edge));
    f=.27;
  }
  if(mat==0){
    // The pad print on the receiver follows its moulding.
    vec2 uv=vec2(p.x,-p.y)*handed/vec2(39.,11.)+.5;
    if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))&&p.z>-17.){
      float ink=texture(label,uv).r;
      albedo=mix(albedo,vec3(.047,.06,.017),ink*.94);
      f+=ink*.13;
    }
    float line=0.;
    if(abs(p.x)<60.){
      float part=p.z+25.-5.3*pow(abs(p.x)/84.,2.);
      line=(1.-smoothstep(.02,.23,abs(part)))*(1.-smoothstep(49.,60.,abs(p.x)));
    }
    occ*=1.-line*.36;
  }
  float pixel=sat(1.-length(fwidth(p))*.22);
  float roughNoise=(noise-.5)*min(.96,.45+.55*pixel);
  N=normalize(N+vec3(roughNoise,rnd(gl_FragCoord.yxx)-.5,0.)*.012);
  vec3 R=reflect(-V,N);
  float facing=sat(dot(N,V));
  float fres=pow(1.-facing,4.);
  vec3 K=normalize(vec3(-.64,.87,.45)-world/560.);
  vec3 fill=normalize(vec3(.8,.1,.92));
  float key=clamp(dot(N,K)*.64+.45,0.,1.);
  float horizon=pow(.5+.5*N.y,1.45);
  float front=sat(dot(N,fill));
  vec3 E=vec3(.162,.18,.156)+vec3(.19,.202,.222)*horizon
    +vec3(.755,.755,.75)*key*key+vec3(.245)*front;
  E*=.98-world.y*.0012;
  E+=vec3(.132,.116,.071)*pow(sat(-N.y),3.);
  vec3 pigment=albedo*albedo;
  vec3 bounce=mix(color*color,vec3(1.),.18);
  vec3 diffuse=E*pigment*mix(bounce*occ,vec3(occ),occ);
  if(rubber)diffuse*=.85;
  if(mat==3)diffuse*=.89;
  vec3 pos=world/425.;
  float soft=f*(1.+.46*(1.-facing));
  vec3 axis=vec3(.15,1.,-.03);
  float window=area(R,normalize(vec3(-.7,.98,.29)-pos),axis,vec2(.94,.25),soft);
  float strip=area(R,normalize(vec3(1.,.32,-.65)-pos),vec3(.15,1.,-.23),vec2(.12,1.45),soft);
  float ceiling=area(R,normalize(vec3(-.11,.28,-1.)-pos),vec3(-.1,1.,.11),vec2(1.2,.55),soft*1.6);
  float edge=area(R,normalize(vec3(-1.,-.05,-.27)-pos),axis,vec2(.18,.84),soft*1.1);
  float floorStrip=area(R,normalize(vec3(-.3,-1.,.16)-pos),vec3(0,0,1.),vec2(1.3,.067),soft*1.3);
  float keyDot=pow(sat(dot(R,K)),18.);
  float middle=area(R,normalize(vec3(.78,.22,.74)-pos),vec3(.1,1.,.05),vec2(.58,.68),soft*2.5);
  vec3 highlight=vec3(1.,.99,.96)*(.64*window + .26*keyDot)
                  +vec3(.9,.96,1.)*(.68*strip+.22*ceiling+.057*middle)
                  +vec3(.98,1.,.9)*(.45*edge+.15*floorStrip);
  float spec=(metal?2.8:(rubber?.119:.51));
  vec3 env=mix(vec3(.07,.064,.039),vec3(.31,.32,.34),smoothstep(-.15,.55,R.y));
  vec3 rgb=diffuse+((spec+fres*(rubber?.31:1.18))*highlight+env*fres*(rubber?.45:1.2))*occ*occ;
  if(metal)rgb+=vec3(.20+.21*R.y)*occ;
  rgb=mix(vec3(.007,.009,.004),rgb,tone);
  rgb=sqrt(max(rgb,vec3(.0)));
  rgb+=roughNoise*.025;
  c=vec4(rgb,1.);
}`;
type GL = WebGL2RenderingContext;

// The baked shell uses little-endian int16 positions, signed byte
// normals, material, ambient occlusion and padding. See scripts/art.
// receiver.py stores byte columns of differences, first for the vertices
// and then for the triangle indices. Restore the exact interleaved buffers.
export async function readMesh(response: Response) {
  if (!response.ok || !response.body) throw new Error("Receiver unavailable");
  const stream = response.body.pipeThrough(new DecompressionStream("deflate"));
  const columns = new Uint8Array(await new Response(stream).arrayBuffer());
  const count = new DataView(columns.buffer).getUint32(0, true);
  const split = 4 + 12 * count;
  if (!count || count > 65_535 || split >= columns.length || (columns.length - split) % 6) {
    throw new Error("Invalid receiver geometry");
  }

  const bytes = new Uint8Array(columns.length);
  bytes.set(columns.subarray(0, 4));
  let source = 4;
  function restore(start: number, end: number, stride: number) {
    for (let column = 0; column < stride; column++) {
      let value = 0;
      for (let i = start + column; i < end; i += stride) {
        value += columns[source];
        source += 1;
        bytes[i] = value;
      }
    }
  }
  restore(4, split, 12);
  restore(split, bytes.length, 2);
  return bytes.buffer;
}

function unpack(data: ArrayBuffer, small: boolean) {
  const count = new DataView(data).getUint32(0, true);
  const bytes = new DataView(data, 4);
  const shell = new Uint16Array(data, 4 + 12 * count);
  const sides = 10;
  const steps = 600;
  const verts = new Float32Array((count + (steps + 1) * sides) * 8);
  const indices = new Uint16Array(shell.length + steps * 6 * sides);
  indices.set(shell);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      verts[i * 8 + j] = bytes.getInt16(i * 12 + j * 2, true) / 225;
      verts[i * 8 + 3 + j] = bytes.getInt8(i * 12 + j + 6) / 127;
    }
    verts[i * 8 + 6] = bytes.getUint8(i * 12 + 9);
    verts[i * 8 + 7] = bytes.getUint8(i * 12 + 10) / 255;
  }
  // Sample equal lengths on the resting cable so turns keep their
  // spacing. The vertex shader deforms it on the GPU while it swings.
  const turn = matrix(restingAngle(small));
  const start = rotatePoint(turn, -131.6, 0, -9.56);
  const guide = rotatePoint(turn, -176.2, 0, -15.4);
  const bend = small ? [-98, 176, -19] : [-13, 210, -26];
  const end = small ? [-4, 316, -16] : [-15, 369, 0];
  let prev = start;
  let length = 0;
  let next = shell.length;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const pos = start.map(
      (v, j) => u ** 3 * v + 3 * u * u * t * guide[j] + 3 * u * t * t * bend[j] + t ** 3 * end[j],
    );
    length += Math.hypot(pos[0] - prev[0], pos[1] - prev[1], pos[2] - prev[2]);
    const a = ((2 * Math.PI) / 7.2) * (length - 8 + 8 * Math.exp(-0.09 * length));
    prev = pos;
    for (let j = 0; j < sides; j++) {
      const phi = (j * 2 * Math.PI) / sides;
      const idx = count + i * sides + j;
      verts.set([t, Math.cos(a), Math.sin(a), Math.cos(phi), Math.sin(phi), 0, 6, 1], idx * 8);
      if (i < steps) {
        const b = idx + (j === sides - 1 ? 1 - sides : 1);
        indices.set([idx, b, idx + sides, b, b + sides, idx + sides], next);
        next += 6;
      }
    }
  }
  return { verts, indices, body: shell.length };
}

function decal(font: string) {
  const label = document.createElement("canvas");
  label.width = 768;
  label.height = 216;
  const ctx = label.getContext("2d")!;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, 768, 216);
  ctx.font = `600 169px ${font}`;
  ctx.letterSpacing = "-9px";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "white";
  ctx.fillText("Loonext", 383, 104);
  // Second o, in olive on the lime shell.
  const o = 383 - ctx.measureText("Loonext").width / 2 + ctx.measureText("Lo").width;
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.fillRect(o - 2, 0, ctx.measureText("o").width + 2, 216);
  return label;
}

export function createReceiver(gl: GL, data: ArrayBuffer, font: string, small: boolean) {
  const program = gl.createProgram();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const reason = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(reason ?? "Could not compile the receiver");
  }
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const { verts, indices, body } = unpack(data, small);
  const positions = gl.createBuffer();
  const faces = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positions);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  function attribute(key: string, n: number, offset: number) {
    const index = gl.getAttribLocation(program, key);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, n, gl.FLOAT, false, 32, offset * 4);
  }
  attribute("xyz", 3, 0);
  attribute("normal", 3, 3);
  attribute("kind", 1, 6);
  attribute("occlusion", 1, 7);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, decal(font));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const size = uniform("size");
  const center = uniform("center");
  const turn = uniform("turn");
  const cord = uniform("cord");
  gl.uniform3f(uniform("view"), 0, 0, 570);
  gl.uniform1f(uniform("handed"), small ? -1 : 1);
  return {
    paint(pose: Pose, dark: boolean) {
      const { w, cx, cy } = pose;
      const h = (w * gl.drawingBufferHeight) / gl.drawingBufferWidth;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(size, w, h);
      gl.uniform2f(center, (cx - 0.5) * w, (0.5 - cy) * h);
      gl.uniformMatrix3fv(turn, false, matrix(pose));
      gl.uniform3fv(cord, dark ? [0.72, 0.9, 0.12] : [0.12, 0.13, 0.11]);
      gl.drawElements(gl.TRIANGLES, cy < 0.14 ? body : indices.length, gl.UNSIGNED_SHORT, 0);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(positions);
      gl.deleteBuffer(faces);
      gl.deleteProgram(program);
    },
  };
}

export const vertexShader = `
attribute vec3 position;
attribute vec3 normal;
uniform mat3 view;
uniform mat3 band;
varying vec3 point;
varying vec3 surface;
void main() {
  point = view * band * position;
  surface = view * band * normal;
  float w = 4.8 - point.z;
  gl_Position = vec4(point.x * 3.22, (point.y + .07) * 3.22, (w - 2.) * .4, w);
}`

export const fragmentShader = `
precision highp float;
varying vec3 point;
varying vec3 surface;
uniform sampler2D layers;
uniform float pixels;
uniform bool rear;

float strip(float d, float width, float blur) {
  return 1. - smoothstep(width - blur, width + blur, abs(d));
}

// Softboxes reflected on the bevels, with a dark flag between the lights.
vec3 studio(vec3 r) {
  float x = r.x - .23 * r.y;
  float y = r.y + .09 * r.x;
  vec3 light = vec3(.008,.006,.04) + vec3(.1,.16,.28) * smoothstep(-.2,.85,y);
  light += vec3(1.8,2.,2.4) * strip(y-.58,.165,.05) * smoothstep(-.75,.3,r.z);
  light += vec3(1.6,1.24,1.9) * strip(y+.36,.052,.035);
  light += vec3(2.9,3.4,3.9) * strip(x+.56,.105,.034) * smoothstep(-.4,.2,r.z);
  light += vec3(1.8,1.7,2.4) * strip(x-.78,.06,.025);
  light += vec3(.8,1.2,1.6) * strip(r.z+.65,.045,.03);
  return light;
}

// Approximate the horizon in the surrounding prism artwork.
vec3 prism(float y) {
  vec3 col = mix(vec3(.025,.015,.11),vec3(.35,.29,.91),smoothstep(-.52,-.15,y));
  col = mix(col,vec3(.49,.59,1.),smoothstep(-.18,.24,y));
  col = mix(col,vec3(.89,.97,1.),smoothstep(.2,.8,y));
  col += vec3(.66,.42,.1) * strip(y+.06,.11,.105);
  return col;
}

void main() {
  vec3 n = normalize(surface);
  vec3 eye = normalize(vec3(0.,0.,4.8) - point);
  float facing = clamp(dot(n,eye),0.,1.);
  vec3 r = reflect(-eye,n);
  vec3 ray = refract(-eye,n,1./1.49);
  float fresnel = .06 + .94 * pow(1.-facing,4.);
  float y = .45 * point.y + 1.35 * ray.y + .15 * ray.x + .15;
  vec3 glass = vec3(prism(y+.022).r,prism(y).g,prism(y-.022).b);
  glass *= mix(vec3(.31,.21,.67),vec3(.94,1.,1.),smoothstep(.18,.92,facing));
  vec3 shine = studio(r);
  if (rear) {
    // Store view depth alongside the far surface, not its opacity.
    gl_FragColor = vec4(.64 * glass + .38 * shine, .5 + point.z * .3);
    return;
  }

  // Refract the far side through the front band. Exclude the same surface
  // where only one band covers the pixel.
  vec2 uv = gl_FragCoord.xy / pixels;
  vec2 bend = ray.xy * (.11 + .06 * (1. - facing));
  vec4 behind = texture2D(layers,uv + bend);
  float depth = .5 + point.z * .3 - behind.a;
  float overlap = smoothstep(.035,.16,depth) * step(.05,behind.a);
  glass = mix(glass,behind.rgb * vec3(.82,.87,.98),.68 * overlap);
  float edge = pow(1. - facing, 2.);
  // A narrow internal reflection outlines the edges against the bright sky.
  float bevel = strip(facing-.39,.11,.14);
  float flag = strip(r.y+.08*r.x+.12,.105,.06) * smoothstep(-.3,.55,r.z);
  glass *= (1.-.87*bevel) * (1.-.77*flag);
  vec3 color = mix(glass,shine,fresnel) + .29 * shine;
  color += vec3(.52,.78,1.) * smoothstep(.42,.94,edge);
  float opacity = clamp(.69 + overlap * .19 + edge + .29 * shine.g + .24 * flag,0.,1.);
  gl_FragColor = vec4(color,opacity);
}`
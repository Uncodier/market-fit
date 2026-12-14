export type HSV = { h: number; s: number; v: number }
const clamp = (value: number) => Math.max(0, Math.min(1, value))
export const colorByte = (value: number) => Math.round(clamp(value) * 255).toString(16).padStart(2, '0')

export function toHSV(hex: string): HSV {
  const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i+2), 16)/255)
  const v = Math.max(r,g,b), chroma = v-Math.min(r,g,b)
  const hue = !chroma ? 0 : v===r ? (g-b)/chroma : v===g ? (b-r)/chroma+2 : (r-g)/chroma+4
  return {h:(hue*60+360)%360,s:v ? chroma/v : 0,v}
}

export function toHex({h,s,v}: HSV) {
  const c=v*s, segment=((h%360)+360)%360/60, x=c*(1-Math.abs(segment%2-1)), m=v-c
  const [r,g,b]=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.floor(segment)]
  return `#${[r,g,b].map(channel=>colorByte(channel+m)).join('')}`
}
import { createBandGeometry, getBandPose, getMachineRotation, rotationMatrix } from './geometry'
import { fragmentShader, vertexShader } from './shaders'

export function createGlassRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', {
    alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'low-power',
  })
  if (!gl) return null

  const program = gl.createProgram()
  const vertices = gl.createBuffer()
  const indices = gl.createBuffer()
  const layers = gl.createTexture()
  const depth = gl.createRenderbuffer()
  const target = gl.createFramebuffer()
  const shaders: WebGLShader[] = []
  const dispose = () => {
    shaders.forEach(shader => gl.deleteShader(shader))
    gl.deleteProgram(program)
    gl.deleteBuffer(vertices)
    gl.deleteBuffer(indices)
    gl.deleteFramebuffer(target)
    gl.deleteRenderbuffer(depth)
    gl.deleteTexture(layers)
  }
  if (!program || !vertices || !indices || !layers || !depth || !target) {
    dispose()
    return null
  }

  for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
    const shader = gl.createShader(type)
    if (!shader) { dispose(); return null }
    shaders.push(shader)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { dispose(); return null }
  gl.useProgram(program)

  const geometry = createBandGeometry()
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW)
  for (const [name, offset] of [['position', 0], ['normal', 12]] as const) {
    const location = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset)
  }

  const poses = [0, 1, 2].map(index => rotationMatrix(getBandPose(index)))
  const view = gl.getUniformLocation(program, 'view')
  const band = gl.getUniformLocation(program, 'band')
  const rear = gl.getUniformLocation(program, 'rear')
  const pixels = gl.getUniformLocation(program, 'pixels')
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.CULL_FACE)
  gl.bindTexture(gl.TEXTURE_2D, layers)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layers, 0)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)

  let resolution = 0
  return {
    resize() {
      const ratio = Math.min(2, Math.max(1.35, window.devicePixelRatio))
      const size = Math.min(896, Math.max(1, Math.round(canvas.clientWidth * ratio)))
      if (size === resolution) return true
      resolution = size
      canvas.width = canvas.height = size
      gl.viewport(0, 0, size, size)
      gl.uniform1f(pixels, size)
      gl.bindTexture(gl.TEXTURE_2D, layers)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, size, size)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    },
    draw(time: number) {
      gl.uniformMatrix3fv(view, false, getMachineRotation(-.38, .62, time))
      // First capture the furthest bands, then sample them through the nearest glass.
      for (const far of [true, false]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, far ? target : null)
        gl.bindTexture(gl.TEXTURE_2D, far ? null : layers)
        gl.uniform1i(rear, Number(far))
        gl.depthFunc(far ? gl.GREATER : gl.LESS)
        gl.clearDepth(far ? 0 : 1)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        for (const pose of poses) {
          gl.uniformMatrix3fv(band, false, pose)
          gl.drawElements(gl.TRIANGLES, geometry.indices.length, gl.UNSIGNED_SHORT, 0)
        }
      }
    },
    dispose,
  }
}
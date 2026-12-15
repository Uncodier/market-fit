import { downloadSettingsQr } from '@/app/components/settings/share-qr'

function prepareDownload() {
  document.body.innerHTML = '<div id="qr"><svg width="72" height="72" viewBox="0 0 41 41"></svg></div>'
  const createObjectURL = jest.fn().mockReturnValue('blob:qr')
  const revokeObjectURL = jest.fn()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  const img = document.createElement('img')
  jest.spyOn(window, 'Image').mockImplementation(() => img)
  const context = { fillRect: jest.fn(), drawImage: jest.fn(), fillStyle: '' }
  const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const toDataURL = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,qr')
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const serialize = jest.spyOn(XMLSerializer.prototype, 'serializeToString')
  downloadSettingsQr('qr', 'north-attendance-qr.png', 'print')
  const source = serialize.mock.calls[0][0] as SVGSVGElement
  img.width = Number(source.getAttribute('width')); img.height = Number(source.getAttribute('height'))
  return { img, context, getContext, toDataURL, click, revokeObjectURL }
}

afterEach(() => { document.body.innerHTML = ''; jest.restoreAllMocks() })

test('print PNG rasterizes the vector at full size with four white modules on every side', () => {
  const { img, context, getContext, toDataURL, click, revokeObjectURL } = prepareDownload()
  const moduleWidth = img.width / 41
  const margin = 4 * moduleWidth
  expect(img.width).toBeGreaterThanOrEqual(1200)
  expect(Number.isInteger(moduleWidth)).toBe(true)
  expect(img.height).toBe(img.width)
  expect(document.querySelector('#qr svg')).toHaveAttribute('width', '72')
  img.dispatchEvent(new Event('load'))
  const canvas = getContext.mock.contexts[0] as HTMLCanvasElement
  expect(canvas.width).toBe(img.width + 2 * margin)
  expect(canvas.height).toBe(canvas.width)
  expect(context.fillStyle).toBe('white')
  expect(context.fillRect).toHaveBeenCalledWith(0, 0, canvas.width, canvas.height)
  expect(context.drawImage).toHaveBeenCalledWith(img, margin, margin)
  expect(toDataURL).toHaveBeenCalledWith('image/png')
  expect(click.mock.contexts[0]).toHaveAttribute('download', 'north-attendance-qr.png')
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:qr')
})

test('an in-flight print download does not finish after its sign was removed', () => {
  const { img, click, revokeObjectURL } = prepareDownload()
  document.getElementById('qr')!.remove()
  img.dispatchEvent(new Event('load'))
  expect(click).not.toHaveBeenCalled()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:qr')
})
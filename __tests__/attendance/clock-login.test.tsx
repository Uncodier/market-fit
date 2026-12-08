import '@testing-library/jest-dom'
import { fireEvent,render,screen,waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ClockLogin } from '@/app/clock/clock-login'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

const draw = (locale = 'en') => render(<LocalizationProvider preferredLocale={locale}><ClockLogin/></LocalizationProvider>)

jest.mock('@/lib/supabase/client',()=>({createClient:jest.fn()}))
const send=jest.fn(),verify=jest.fn(),refresh=jest.fn()
const oldSms=process.env.NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED,oldWa=process.env.NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED
beforeEach(()=>{jest.clearAllMocks();jest.mocked(useRouter).mockReturnValue({refresh} as never)
  jest.mocked(createClient).mockReturnValue({auth:{signInWithOtp:send,verifyOtp:verify}} as never)
  send.mockResolvedValue({error:null});verify.mockResolvedValue({data:{user:{id:'verified'}},error:null})})
afterAll(()=>{for(const [key,val] of [['NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED',oldSms],['NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED',oldWa]] as const){if(val===undefined)delete process.env[key];else process.env[key]=val}})
it('hides unverified delivery integrations; a successful email check only refreshes the personal session',async()=>{
  delete process.env.NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED;delete process.env.NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED
  draw();expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Email on your employee profile'),{target:{value:'worker@example.test'}});fireEvent.click(screen.getByText('Send code'))
  fireEvent.change(await screen.findByLabelText('One-time code'),{target:{value:'123456'}});fireEvent.click(screen.getByText('Verify code'))
  await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(1));expect(verify).toHaveBeenCalledWith({email:'worker@example.test',token:'123456',type:'email'})
})
it.each(['sms','whatsapp'])('uses the configured %s channel and does not sign in on failed verification',async channel=>{
  process.env.NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED='true';process.env.NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED='true';verify.mockResolvedValue({error:new Error('provider unavailable')})
  draw();fireEvent.change(screen.getByLabelText('Verification channel'),{target:{value:channel}})
  fireEvent.change(screen.getByLabelText('Phone number with country code'),{target:{value:'+12025550123'}});fireEvent.click(screen.getByText('Send code'))
  fireEvent.change(await screen.findByLabelText('One-time code'),{target:{value:'123456'}});fireEvent.click(screen.getByText('Verify code'))
  await screen.findByText(/Could not complete verification/);expect(send).toHaveBeenCalledWith({phone:'+12025550123',options:{shouldCreateUser:true,channel}});expect(refresh).not.toHaveBeenCalled()
})
it('uses the visitor language and puts the primary email action first when no phone integration exists',()=>{
  delete process.env.NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED;delete process.env.NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED
  draw('es');expect(screen.getByLabelText('Correo de tu ficha de empleado')).toBeVisible();expect(screen.getByRole('button',{name:'Enviar código'})).toBeVisible();expect(screen.queryByRole('combobox')).toBeNull()
})
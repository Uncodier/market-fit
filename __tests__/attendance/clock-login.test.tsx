import '@testing-library/jest-dom'
import { fireEvent,render,screen,waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ClockLogin } from '@/app/clock/clock-login'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

const draw = (locale = 'en') => render(<LocalizationProvider preferredLocale={locale}><ClockLogin/></LocalizationProvider>)

jest.mock('@/lib/supabase/client',()=>({createClient:jest.fn()}))
const send=jest.fn(),verify=jest.fn(),refresh=jest.fn()
beforeEach(()=>{jest.clearAllMocks();jest.mocked(useRouter).mockReturnValue({refresh} as never)
  jest.mocked(createClient).mockReturnValue({auth:{signInWithOtp:send,verifyOtp:verify}} as never)
  send.mockResolvedValue({error:null});verify.mockResolvedValue({data:{user:{id:'verified'}},error:null})})
it('shows delivery channels; a successful email check only refreshes the personal session',async()=>{
  draw();expect(screen.queryByRole('combobox')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Email on your employee profile'),{target:{value:'worker@example.test'}});fireEvent.click(screen.getByText('Send code'))
  fireEvent.change(await screen.findByLabelText('One-time code'),{target:{value:'123456'}});fireEvent.click(screen.getByText('Verify code'))
  await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(1));expect(verify).toHaveBeenCalledWith({email:'worker@example.test',token:'123456',type:'email'})
})
it.each(['sms','whatsapp'])('uses the configured %s channel and does not sign in on failed verification',async channel=>{
  verify.mockResolvedValue({error:new Error('provider unavailable')})
  draw();fireEvent.change(screen.getByLabelText('Verification channel'),{target:{value:channel}})
  fireEvent.change(screen.getByLabelText('Phone number with country code'),{target:{value:'+12025550123'}});fireEvent.click(screen.getByText('Send code'))
  fireEvent.change(await screen.findByLabelText('One-time code'),{target:{value:'123456'}});fireEvent.click(screen.getByText('Verify code'))
  await screen.findByText(/Could not complete verification/);expect(send).toHaveBeenCalledWith({phone:'+12025550123',options:{shouldCreateUser:true,channel}});expect(refresh).not.toHaveBeenCalled()
})
it('uses the visitor language and puts the primary email action first',()=>{
  draw('es');expect(screen.getByLabelText('Correo de tu ficha de empleado')).toBeVisible();expect(screen.getByRole('button',{name:'Enviar código'})).toBeVisible();expect(screen.getByRole('combobox')).toHaveValue('email')
})
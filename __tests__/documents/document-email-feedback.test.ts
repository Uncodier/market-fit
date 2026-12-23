import { toast } from "sonner"
import { rawLocaleMessages } from "@/app/context/locale-catalog"
import { withDocumentEmailFeedback } from "@/app/documents/document-email-feedback"

jest.mock("sonner", () => ({ toast: { success: jest.fn(), warning: jest.fn(), error: jest.fn() } }))
const t = (key: string) => rawLocaleMessages.es[key]

beforeEach(() => { jest.clearAllMocks() })

it.each(["unconfirmed", "disconnected"])("updates passive status without a toast when %s", async state => {
  const onUpdate = jest.fn()
  window.addEventListener("document-email-update", onUpdate, { once: true })
  const send = state === "disconnected" ? Promise.reject(new Error("private"))
    : Promise.resolve({ error: "private", emailStatus: "unconfirmed" as const })
  expect(await withDocumentEmailFeedback(send, t, "order")).toBeNull()
  expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ detail: { documentId: "order", status: "unconfirmed" } }))
  expect(toast.warning).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()
})

it.each([
  ["not_sent", "Contacta con soporte"],
  ["too_large", "demasiado grande"],
] as const)("localizes %s without exposing technical details", async (emailStatus, text) => {
  expect(await withDocumentEmailFeedback(Promise.resolve({ error: "private", emailStatus }), t, "order")).toBeNull()
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(text))
  expect(toast.warning).not.toHaveBeenCalled()
})

it("preserves validation errors and returns only confirmed sends to the success flow", async () => {
  const error = "Client email is required"
  expect(await withDocumentEmailFeedback(Promise.resolve({ error }), t, "order")).toBeNull()
  expect(toast.error).toHaveBeenCalledWith(error)
  const accepted = { success: true, emailStatus: "processing" as const }
  expect(await withDocumentEmailFeedback(Promise.resolve(accepted), t, "order")).toBe(accepted)
  expect(toast.success).toHaveBeenCalledWith("Correo en proceso de envío", { id: "mail:order" })
  expect(toast.error).toHaveBeenCalledTimes(1)
  expect(toast.warning).not.toHaveBeenCalled()
})
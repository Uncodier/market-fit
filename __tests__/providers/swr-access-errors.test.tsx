import type { ReactNode } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import useSWR, { SWRConfig } from "swr"
import { SWRProvider } from "@/app/providers/swr-provider"

function Wrapper({ children }: { children: ReactNode }) {
  return <SWRProvider><SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0,
    revalidateOnFocus: false }}>{children}</SWRConfig></SWRProvider>
}

afterEach(() => jest.useRealTimers())

it('keeps one slow recovery loading without flashing an error or starting another read', async () => {
  jest.useFakeTimers()
  let finish!: (value: string) => void
  const fetcher = jest.fn().mockRejectedValueOnce(new TypeError('Network error'))
    .mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
  function List() {
    const { data, error, isLoading } = useSWR('slow-recovery', fetcher)
    return <div>{isLoading ? 'Loading' : error?.message ?? data}</div>
  }
  render(<Wrapper><List /></Wrapper>)
  await act(async () => { await jest.advanceTimersByTimeAsync(30_000) })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Loading')).toBeInTheDocument()
  await act(async () => { finish('Recovered') })
  expect(screen.getByText('Recovered')).toBeInTheDocument()
})

it('settles after one automatic retry during an outage', async () => {
  jest.useFakeTimers()
  const fetcher = jest.fn().mockRejectedValue(new TypeError('Network error'))
  function List() {
    const { error, isLoading } = useSWR('outage', fetcher)
    return <div>{isLoading ? 'Loading' : error?.message}</div>
  }
  render(<Wrapper><List /></Wrapper>)
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000) })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Network error')).toBeInTheDocument()
})

it('skips the pending retry if a refresh has already recovered the resource', async () => {
  jest.useFakeTimers()
  const fetcher = jest.fn().mockRejectedValueOnce(new TypeError('Network error')).mockResolvedValue('Recovered')
  function List() {
    const { data, mutate } = useSWR('recovered-before-backoff', fetcher)
    return <button onClick={() => { void mutate() }}>{data ?? 'Refresh'}</button>
  }
  render(<Wrapper><List /></Wrapper>)
  await act(async () => { await jest.advanceTimersByTimeAsync(0) })
  fireEvent.click(screen.getByText('Refresh'))
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000) })
  expect(screen.getByText('Recovered')).toBeInTheDocument()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it.each(["Forbidden", "Not authenticated"])("shows %s immediately and never automatically retries", async message => {
  jest.useFakeTimers()
  const fetcher = jest.fn(async () => { throw new Error(message) })
  function List() {
    const { error, isLoading } = useSWR(["secured", message], fetcher)
    return <div>{isLoading ? "Loading" : error?.message}</div>
  }
  render(<Wrapper><List /></Wrapper>)
  expect(await screen.findByText(message)).toBeInTheDocument()
  await act(async () => { jest.advanceTimersByTime(30000) })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it("does not keep showing cached data after a refresh denies access", async () => {
  const fetcher = jest.fn().mockResolvedValueOnce("Private data")
    .mockRejectedValue(new Error("Forbidden"))
  function List() {
    const { data, error, mutate } = useSWR("secured-refresh", fetcher)
    return <>{error ? <div role="alert">{error.message}</div> : <div>{data}</div>}
      <button onClick={() => { void mutate() }}>Refresh</button></>
  }
  render(<Wrapper><List /></Wrapper>)
  expect(await screen.findByText("Private data")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden")
  expect(screen.queryByText("Private data")).not.toBeInTheDocument()
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
})
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CancelCheckoutOperation } from "@/app/pos/components/CancelCheckoutOperation";
import { cancelPosCheckout } from "@/app/pos/local/cancel-checkout";
jest.mock("@/app/pos/local/cancel-checkout", () => ({ cancelPosCheckout: jest.fn() }));
const onResolved = jest.fn();
beforeEach(() => { jest.clearAllMocks(); });
it("requires explicit confirmation and a reason, then refreshes confirmed cancellation", async () => {
  jest.mocked(cancelPosCheckout).mockResolvedValue({ state: "rejected", orderCancelled: true, message: "Cancelled" });
  render(<CancelCheckoutOperation siteId="site" rowId="row" onResolved={onResolved} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel order and payment" }));
  expect(screen.getByRole("button", { name: "Confirm cancellation" })).toBeDisabled();
  expect(cancelPosCheckout).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Wrong payment" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));
  await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
  expect(cancelPosCheckout).toHaveBeenCalledWith("site", "row", "Wrong payment", true);
});
it("does not claim success after a stalled cancellation", async () => {
  jest.useFakeTimers();
  jest.mocked(cancelPosCheckout).mockReturnValue(new Promise(() => {}));
  const view = render(<CancelCheckoutOperation siteId="site" rowId="row" onResolved={onResolved} />);
  try {
    fireEvent.click(screen.getByRole("button", { name: "Cancel order and payment" }));
    fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Wrong payment" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(screen.getByRole("alert")).toHaveTextContent("Cancellation is not confirmed");
    expect(onResolved).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Keep operation" })).toBeEnabled();
  } finally { view.unmount(); jest.useRealTimers(); }
});

it("resets confirmation on selection change and does not apply the previous response to another row", async () => {
  let finish!: () => void;
  jest.mocked(cancelPosCheckout).mockReturnValue(new Promise(resolve => {
    finish = () => resolve({ state: 'rejected', message: 'Cancelled' });
  }));
  const view = render(<CancelCheckoutOperation siteId="site" rowId="first" onResolved={onResolved} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel order and payment" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Wrong tender on first" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));
  view.rerender(<CancelCheckoutOperation siteId="site" rowId="second" onResolved={onResolved} />);
  await act(async () => { finish(); });
  expect(onResolved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel order and payment" }));
  expect(screen.getByLabelText("Cancellation reason")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Confirm cancellation" })).toBeDisabled();
});
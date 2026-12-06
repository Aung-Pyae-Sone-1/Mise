// What the closing reminder shows, worked out from the closing status. A plain
// function with no React and no browser in it, so the rules are easy to test.
//
// The reminder never locks anything: it only says what is still open.
// - Popup: once per business day, when the closing window is open and the jobs are not done.
// - Banner: from when the window opens until both jobs are done (also after the
//   window ends, until the business day ends).
// - Neither on the closing pages themselves: their own checklist says the same.
//   No banner on the home page either: its closing card says the same.

export type ReminderStatus = {
  business_day: string;
  state: "before" | "open" | "after";
  sales_uploaded: boolean;
  ingredients_counted: number;
  ingredients_total: number;
  done: boolean;
};

export type ReminderView = {
  popup: boolean;
  banner: boolean;
  next: "/closing" | "/closing/count"; // the first job still open
  message: string;
  jobs: string;
};

export function reminderView(status: ReminderStatus, { pathname, popupSeenOn }: { pathname: string; popupSeenOn: string | null }): ReminderView {
  const onClosingPage = pathname === "/closing" || pathname.startsWith("/closing/");
  const pending = status.state !== "before" && !status.done;
  const counted = status.ingredients_counted >= status.ingredients_total;
  return {
    popup: pending && status.state === "open" && !onClosingPage && popupSeenOn !== status.business_day,
    banner: pending && !onClosingPage && pathname !== "/",
    next: status.sales_uploaded ? "/closing/count" : "/closing",
    message: status.state === "open" ? "Time to close: upload the sales and count the stock." : "The closing window has ended, but closing is not finished.",
    jobs: [
      status.sales_uploaded ? "Sales uploaded." : "Sales not uploaded yet.",
      counted ? "All stock counted." : `${status.ingredients_counted} of ${status.ingredients_total} counted.`,
    ].join(" "),
  };
}

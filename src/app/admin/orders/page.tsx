import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function londonMonthBoundary(year: number, month: number) {
  const wallClockMidnight = Date.UTC(year, month - 1, 1);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(wallClockMidnight));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const renderedAsUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second")
  );

  return new Date(wallClockMidnight - (renderedAsUtc - wallClockMidnight));
}

function londonDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
  };
}

function paidPayment(order: any) {
  const payments = Array.isArray(order.payments)
    ? order.payments
    : order.payments
      ? [order.payments]
      : [];

  return payments.find((payment: any) => payment.status === "paid") ?? null;
}

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    year?: string;
    month?: string;
  }>;
}) {
  await requireAdmin();

  const {
    status,
    year: requestedYear,
    month: requestedMonth,
  } = await searchParams;


  let ordersQuery =
    supabaseAdmin
      .from("orders")
      .select(`
        id,
        order_reference,
        status,
        paid_at,
        assigned_translator_id,
        claimed_at,
        payments (
          amount,
          status
        ),
        enquiries (
          full_name,
          email,
          source_language,
          target_language,
          document_type,
          turnaround,
          indicative_price
        )
      `);


  if (status) {
    ordersQuery =
      ordersQuery.eq(
        "status",
        status
      );
  }


  const {
    data: orders,
    error,
  } =
    await ordersQuery.order(
      "created_at",
      {
        ascending: false,
      }
    );


  if (error) {
    throw new Error("Unable to load orders.");
  }


  const currentLondonDate = londonDateParts(new Date());
  const year = /^\d{4}$/.test(requestedYear ?? "")
    ? Math.min(currentLondonDate.year, Math.max(2020, Number(requestedYear)))
    : currentLondonDate.year;
  const month = /^\d{1,2}$/.test(requestedMonth ?? "")
    ? Math.min(12, Math.max(1, Number(requestedMonth)))
    : null;
  const yearStart = londonMonthBoundary(year, 1);
  const nextYearStart = londonMonthBoundary(year + 1, 1);

  const paidYearOrders: any[] = [];
  let pageOffset = 0;
  while (true) {
    const { data: yearOrders, error: yearOrdersError } = await supabaseAdmin
      .from("orders")
      .select("id,paid_at,payments(amount,status)")
      .gte("paid_at", yearStart.toISOString())
      .lt("paid_at", nextYearStart.toISOString())
      .order("paid_at", { ascending: true })
      .range(pageOffset, pageOffset + 999);

    if (yearOrdersError) {
      throw new Error("Unable to load paid orders for the selected year.");
    }

    paidYearOrders.push(...(yearOrders ?? []));
    if ((yearOrders ?? []).length < 1000) break;
    pageOffset += 1000;
  }

  const paidOrdersWithPayment = paidYearOrders.flatMap((order) => {
    const payment = paidPayment(order);
    return payment ? [{ order, payment }] : [];
  });

  const monthlyStats = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    orders: 0,
    total: 0,
  }));
  const daysInSelectedMonth = month
    ? new Date(Date.UTC(year, month, 0)).getUTCDate()
    : 0;
  const dailyStats = Array.from({ length: daysInSelectedMonth }, (_, index) => ({
    day: index + 1,
    orders: 0,
    total: 0,
  }));

  for (const { order, payment } of paidOrdersWithPayment) {
    const paidDate = londonDateParts(new Date(order.paid_at));
    const monthlyStat = monthlyStats[paidDate.month - 1];
    if (monthlyStat) {
      monthlyStat.orders += 1;
      monthlyStat.total += Number(payment.amount ?? 0);
    }
    if (month === paidDate.month) {
      const dailyStat = dailyStats[paidDate.day - 1];
      if (dailyStat) {
        dailyStat.orders += 1;
        dailyStat.total += Number(payment.amount ?? 0);
      }
    }
  }

  const yearPaidTotal = monthlyStats.reduce((total, item) => total + item.total, 0);
  const yearPaidOrderCount = monthlyStats.reduce((total, item) => total + item.orders, 0);
  const selectedMonthStats = month ? monthlyStats[month - 1] : null;
  const monthName = (value: number, style: "long" | "short" = "long") =>
    new Intl.DateTimeFormat("en-GB", { month: style, timeZone: "Europe/London" })
      .format(new Date(Date.UTC(year, value - 1, 15, 12)));
  const chartStats = month
    ? dailyStats.map((item) => ({
        label: String(item.day),
        period: `${monthName(month)} ${item.day}`,
        orders: item.orders,
        total: item.total,
      }))
    : monthlyStats.map((item) => ({
        label: monthName(item.month, "short"),
        period: monthName(item.month),
        orders: item.orders,
        total: item.total,
      }));
  const chartMax = Math.max(1, ...chartStats.map((item) => item.orders));

  const { data: downloadEvents, error: downloadEventsError } = orders?.length
    ? await supabaseAdmin
        .from("certificate_download_events")
        .select("order_id,downloaded_at")
        .in("order_id", orders.map((order: any) => order.id))
        .order("downloaded_at", { ascending: false })
    : { data: [], error: null };

  if (downloadEventsError) {
    console.error("Unable to load client download activity:", downloadEventsError);
  }

  const downloadActivity = new Map<string, { count: number; timestamps: string[] }>();
  for (const event of downloadEvents ?? []) {
    const activity = downloadActivity.get(event.order_id) ?? { count: 0, timestamps: [] };
    activity.count += 1;
    if (activity.timestamps.length < 10) activity.timestamps.push(event.downloaded_at);
    downloadActivity.set(event.order_id, activity);
  }

  const {
    data: translators,
    error: translatorsError,
  } = await supabaseAdmin
    .from("translators")
    .select(`
      id,
      display_name
    `);


  if (translatorsError) {
    console.error(
      "Unable to load translators:",
      translatorsError
    );
  }


  const translatorMap =
    new Map(
      (translators ?? []).map(
        (translator) => [
          translator.id,
          translator.display_name,
        ]
      )
    );


  return (
    <main className="min-h-screen bg-[#f5f8f6] px-6 py-10 text-[#13201a]">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between gap-5">
          <div>
            <a
              href="/admin"
              className="text-sm font-semibold text-[#087f5b]"
            >
              ← Dashboard
            </a>

            <h1 className="mt-3 text-4xl font-bold">
              {status === "in_translation"
                ? "Orders In Translation"
                : status === "quality_check"
                  ? "Orders in Quality Check"
                  : "Orders"}
            </h1>

            {status && (
              <div className="mt-4">
                <a
                  href="/admin/orders"
                  className="text-sm font-semibold text-[#087f5b]"
                >
                  Clear filter
                </a>
              </div>
            )}
          </div>
        </div>

        <section className="mt-8 rounded-2xl border border-[#dce6df] bg-white p-6">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <h2 className="text-lg font-semibold">Paid Orders — {year}</h2>
              <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm text-[#607067]">
                <span>Year: <strong className="text-[#13201a]">{yearPaidOrderCount} orders</strong></span>
                <span>Paid total: <strong className="text-[#13201a]">£{yearPaidTotal.toFixed(2)}</strong></span>
                {selectedMonthStats && (
                  <>
                    <span>{monthName(month!)}: <strong className="text-[#13201a]">{selectedMonthStats.orders} orders</strong></span>
                    <span>Month total: <strong className="text-[#13201a]">£{selectedMonthStats.total.toFixed(2)}</strong></span>
                  </>
                )}
              </div>
            </div>

            <form action="/admin/orders" method="get" className="flex flex-wrap items-end gap-3">
              {status && <input type="hidden" name="status" value={status} />}
              <label className="grid gap-1 text-xs font-semibold text-[#607067]">
                Year
                <select name="year" defaultValue={String(year)} className="rounded-lg border border-[#dce6df] bg-white px-3 py-2 text-sm text-[#13201a]">
                  {Array.from({ length: currentLondonDate.year - 2019 }, (_, index) => currentLondonDate.year - index).map((optionYear) => (
                    <option key={optionYear} value={optionYear}>{optionYear}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-semibold text-[#607067]">
                Month
                <select name="month" defaultValue={month ? String(month) : ""} className="rounded-lg border border-[#dce6df] bg-white px-3 py-2 text-sm text-[#13201a]">
                  <option value="">All months</option>
                  {monthlyStats.map((item) => (
                    <option key={item.month} value={item.month}>{monthName(item.month)}</option>
                  ))}
                </select>
              </label>
              <button type="submit" className="rounded-lg bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a4c]">
                Show
              </button>
            </form>
          </div>

          <div className="mt-7 border-t border-[#edf1ee] pt-5">
            <h3 className="font-semibold">
              {month
                ? `Paid orders per day — ${monthName(month)} ${year}`
                : `Paid orders by month — ${year}`}
            </h3>
            <p className="mt-1 text-sm text-[#69766f]">
              {month
                ? "Each bar shows the number of paid orders on that day. Hover over a bar to see the paid total."
                : "Each bar shows the number of paid orders in that month. Hover over a bar to see the paid total."}
            </p>
            <div className="mt-5 overflow-x-auto pb-1">
              <div className={`flex h-48 items-end gap-1 border-b border-[#dce6df] pb-2 ${month ? "min-w-[680px]" : "min-w-[560px]"}`}>
                {chartStats.map((item) => {
                  const label = item.label;
                  const height = item.orders === 0 ? 2 : Math.max(8, (item.orders / chartMax) * 132);

                  return (
                    <div key={label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                      <span className="h-4 text-[10px] font-semibold text-[#607067]">
                        {item.orders > 0 ? item.orders : ""}
                      </span>
                      <div
                        title={`${item.period}: ${item.orders} paid orders, £${item.total.toFixed(2)}`}
                        aria-label={`${label}: ${item.orders} paid orders, £${item.total.toFixed(2)}`}
                        className={`w-full max-w-10 rounded-t-md ${item.orders ? "bg-[#0a8f67]" : "bg-[#e6eee9]"}`}
                        style={{ height: `${height}px` }}
                      />
                      <span className="text-[10px] text-[#607067]">{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <div className="mt-8 overflow-hidden rounded-2xl border border-[#dce6df] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f3f7f4]">
                <tr>
                  <th className="px-5 py-4">Reference</th>
                  <th className="px-5 py-4">Client</th>
                  <th className="px-5 py-4">Language</th>
                  <th className="px-5 py-4">Document</th>
                  <th className="px-5 py-4">Amount</th>
                  <th className="px-5 py-4">Client Downloads</th>
                  <th className="px-5 py-4">Translator</th>
                  <th className="px-5 py-4">Claimed At</th>
                  <th className="px-5 py-4">Status</th>
                </tr>
              </thead>

              <tbody>
                {(orders ?? []).map((order: any) => {
                  const enquiry =
                    Array.isArray(order.enquiries)
                      ? order.enquiries[0]
                      : order.enquiries;

                  const translatorName =
                    order.assigned_translator_id
                      ? translatorMap.get(
                          order.assigned_translator_id
                        )
                      : null;

                  const downloadInfo = downloadActivity.get(order.id);
                  const downloadTooltip = downloadInfo?.timestamps.length
                    ? downloadInfo.timestamps
                        .map((timestamp) => new Date(timestamp).toLocaleString("en-GB", { timeZone: "Europe/London" }))
                        .join("\n")
                    : "No client downloads recorded";

                  return (
                    <tr
                      key={order.id}
                      className="border-t border-[#edf1ee]"
                    >
                      <td className="px-5 py-4">
                        <a
                          href={`/admin/orders/${order.order_reference}`}
                          className="font-semibold text-[#087f5b]"
                        >
                          {order.order_reference}
                        </a>
                      </td>

                      <td className="px-5 py-4">
                        <div className="font-medium">
                          {enquiry?.full_name}
                        </div>

                        <div className="text-xs text-[#6b776f]">
                          {enquiry?.email}
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        {enquiry?.source_language} →{" "}
                        {enquiry?.target_language}
                      </td>

                      <td className="px-5 py-4">
                        {enquiry?.document_type}
                      </td>

                      <td className="px-5 py-4">
                        £{Number(
                          enquiry?.indicative_price ?? 0
                        ).toFixed(2)}
                      </td>


                      <td
                        className="px-5 py-4"
                        title={downloadEventsError ? "Download history is unavailable" : downloadTooltip}
                        aria-label={downloadEventsError ? "Download history is unavailable" : downloadTooltip}
                      >
                        {downloadEventsError
                          ? "—"
                          : downloadInfo?.count ?? 0}
                      </td>

                      <td className="px-5 py-4">
                        {translatorName ? (
                          <span className="font-medium">
                            {translatorName}
                          </span>
                        ) : (
                          <span className="text-[#8a6418]">
                            Unassigned
                          </span>
                        )}
                      </td>


                      <td className="px-5 py-4 whitespace-nowrap">
                        {order.claimed_at
                          ? new Date(
                              order.claimed_at
                            ).toLocaleString(
                              "en-GB"
                            )
                          : "—"}
                      </td>


                      <td className="px-5 py-4">
                        {order.status}
                      </td>
                    </tr>
                  );
                })}

                {(orders ?? []).length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-5 py-10 text-center text-[#6b776f]"
                    >
                      No paid orders yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}

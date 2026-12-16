export default function ClienteDashboardLoading() {
  return (
    <div className="max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6 animate-pulse">
      {/* Welcome Card Skeleton */}
      <section className="bg-white rounded-2xl border border-slate-200/80 px-5 py-6 sm:px-7 sm:py-7">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 shrink-0" />
          <div className="space-y-2.5 flex-1 max-w-md">
            <div className="h-3 w-28 rounded bg-emerald-100/80" />
            <div className="h-7 w-64 rounded-lg bg-slate-200/80" />
            <div className="h-3.5 w-48 rounded bg-slate-100" />
          </div>
        </div>
      </section>

      {/* Tabs & Metrics Skeleton */}
      <div className="flex items-center gap-2">
        <div className="h-10 w-36 rounded-xl bg-white border border-slate-200/80" />
        <div className="h-10 w-44 rounded-xl bg-white border border-slate-200/80" />
        <div className="h-10 w-36 rounded-xl bg-white border border-slate-200/80" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3"
          >
            <div className="h-3.5 w-24 rounded bg-slate-100" />
            <div className="h-8 w-16 rounded-lg bg-slate-200/80" />
            <div className="h-3 w-32 rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Main Content Table Skeleton */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="h-5 w-48 rounded bg-slate-200/80" />
          <div className="h-9 w-56 rounded-xl bg-slate-100" />
        </div>
        <div className="space-y-2.5 pt-2">
          {[1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="h-12 w-full rounded-xl bg-slate-50 border border-slate-100"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

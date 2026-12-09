export default function PublicPageLoading() {
  return (
    <div className="min-h-screen bg-background pt-28 pb-16 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-8 animate-pulse">
        <div className="mx-auto h-10 w-72 rounded-xl bg-muted" />
        <div className="mx-auto h-5 w-96 max-w-full rounded-lg bg-muted/70" />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 pt-4">
          <div className="h-72 rounded-2xl border border-border bg-card/60" />
          <div className="h-72 rounded-2xl border border-border bg-card/60" />
          <div className="h-72 rounded-2xl border border-border bg-card/60" />
        </div>
      </div>
    </div>
  )
}

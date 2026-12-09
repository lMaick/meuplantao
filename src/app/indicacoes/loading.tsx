import { Skeleton } from "@/components/ui/skeleton";

export default function ReferralLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-5 px-5 py-6" role="status">
      <span className="sr-only">Carregando seu link de indicação.</span>
      <Skeleton className="h-8 w-36 motion-reduce:animate-none" />
      <div className="space-y-4 rounded-2xl border p-5" aria-hidden="true">
        <Skeleton className="h-6 w-3/4 motion-reduce:animate-none" />
        <Skeleton className="h-20 w-full motion-reduce:animate-none" />
        <Skeleton className="h-11 w-full motion-reduce:animate-none" />
        <Skeleton className="h-11 w-40 motion-reduce:animate-none" />
      </div>
    </div>
  );
}

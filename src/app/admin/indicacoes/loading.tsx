import { Skeleton } from "@/components/ui/skeleton";

export default function ReferralAdminLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-5 py-6" role="status">
      <span className="sr-only">Carregando o relatório de indicações.</span>
      <Skeleton className="h-8 w-48 motion-reduce:animate-none" />
      <div className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((index) => <Skeleton className="h-20 w-full motion-reduce:animate-none" key={index} />)}
      </div>
      <Skeleton className="h-20 w-full motion-reduce:animate-none" />
      <Skeleton className="h-44 w-full motion-reduce:animate-none" />
    </div>
  );
}

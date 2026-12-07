import { cn } from "@/lib/utils";
import { initial } from "../format";

export function NoticeAvatar({ name, className }: { name: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-pill bg-primary/10 font-semibold text-primary",
        className,
      )}
    >
      {initial(name)}
    </span>
  );
}

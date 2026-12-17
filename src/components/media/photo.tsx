import { ImageIcon } from "lucide-react";
import Image from "next/image";
import { cn } from "@/lib/utils";

export type PhotoSource = {
  src: string;
  alt: string;
  /** Photographer and source, kept for licence records, e.g. "Jane Doe / Unsplash". */
  credit: string;
  /** CSS object-position for the crop, e.g. "50% 30%". Defaults to centre. */
  position?: string;
};

export type PhotoProps = {
  photo?: PhotoSource;
  /** What belongs here, shown while no photo is set, e.g. "Fresh vegetables at a Gulshan market". */
  intent: string;
  sizes: string;
  priority?: boolean;
  className?: string;
};

/**
 * Editorial photo frame. Until a real photo is supplied it shows a quiet
 * frame that names the intended shot, so layouts can be reviewed honestly.
 */
export function Photo({ photo, intent, sizes, priority = false, className }: PhotoProps) {
  return (
    <div className={cn("relative overflow-hidden bg-stone-100", className)}>
      {photo ? (
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover"
          style={photo.position ? { objectPosition: photo.position } : undefined}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-ink-600">
          <ImageIcon className="size-8 text-stone-400" strokeWidth={1.5} aria-hidden="true" />
          <p className="max-w-56 text-caption">Photo: {intent}</p>
        </div>
      )}
    </div>
  );
}

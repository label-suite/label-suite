import { Upload } from "lucide-react";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { avatarInitials, shownName } from "@/components/app-shell/user-display";
import { Button } from "@/components/ui/button";
import { useBlobImage } from "@/lib/use-blob-image";

import { FieldMessage } from "./field-message";
import type { AccountName } from "./notice";

/** The preview and actions for the current profile draft. */
export interface AvatarSlotProps {
  /** Account used to derive the default initials. */
  account: AccountName;
  /** The selected or previously saved image bytes. */
  image: Blob | undefined;
  /** The user can remove a selected or already saved image. */
  removable: boolean;
  /** Lock the whole row while its form is submitting. */
  disabled: boolean;
  /** A file failed local or remote validation. */
  invalid: boolean;
  /** Stage a file or an explicit removal. */
  onChange: (file: File | null) => void;
  /** The editing cell is closed: only the picture, out of the tab order, with no actions. */
  locked?: boolean;
}

/** Props of {@link AvatarPicture}. */
interface AvatarPictureProps {
  /** Account used to derive the default initials. */
  account: AccountName;
  /** The image to show, if any. */
  image: Blob | undefined;
  /** Receives the image element, so the blob URL is released on leave. */
  imageRef: ReturnType<typeof useBlobImage>;
}

/** The 72px circle: the picture, or the initials when there is none. */
function AvatarPicture({ account, image, imageRef }: AvatarPictureProps) {
  return (
    <span
      data-testid="avatar-preview"
      aria-hidden="true"
      className="flex size-[72px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-ring text-(length:--text-h3) font-bold text-primary-foreground"
    >
      {image ? (
        <img ref={imageRef} alt="" className="size-full object-cover object-center" />
      ) : (
        avatarInitials(shownName({ ...account, roleLabelKey: "" }))
      )}
    </span>
  );
}

/** A native file picker with a keyboard-operable circular preview. */
export function AvatarSlot({
  account,
  image,
  removable,
  disabled,
  invalid,
  onChange,
  locked = false,
}: AvatarSlotProps) {
  const { t } = useTranslation("profile");
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hint = useId();
  const error = useId();
  const imageRef = useBlobImage(image);
  if (locked) {
    return (
      <div className="mb-(--space-sm) flex min-w-0 items-end gap-(--space-md)">
        <AvatarPicture account={account} image={image} imageRef={imageRef} />
      </div>
    );
  }
  return (
    <div className="mb-(--space-sm) flex min-w-0 items-end gap-(--space-md)">
      {/* The 72px avatar (avatar.md) and the 3px focus outline offset have no matching token. */}
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-label={t("info.avatar.upload")}
        aria-describedby={invalid ? `${hint} ${error}` : hint}
        className="group relative size-[72px] shrink-0 cursor-pointer rounded-full outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[3px] focus-visible:outline-ring disabled:cursor-default"
        onClick={() => picker.current?.click()}
      >
        <AvatarPicture account={account} image={image} imageRef={imageRef} />
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center rounded-full bg-foreground/50 text-primary-foreground opacity-0 transition-opacity group-hover:opacity-100 motion-reduce:transition-none"
        >
          <Upload className="size-5" />
        </span>
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onChange(file);
        }}
      />
      <div className="min-w-0">
        {removable && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="-ml-2 mb-1 h-auto px-2 py-1 text-error hover:bg-error-bg hover:text-error"
            onClick={() => {
              onChange(null);
              trigger.current?.focus();
            }}
          >
            {t("info.avatar.remove")}
          </Button>
        )}
        <p id={hint} className="text-(length:--text-caption) text-muted-foreground">
          {t("info.avatar.hint")}
        </p>
        <FieldMessage id={error} message={invalid ? t("info.avatar.invalid") : undefined} />
      </div>
    </div>
  );
}

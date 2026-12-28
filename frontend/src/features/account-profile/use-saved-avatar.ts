import {
  getGetCurrentProfileAvatarQueryKey,
  useGetCurrentProfileAvatar,
} from "@/api/generated/label-suite";

/** What the profile picture may be (spec frontend-api-client). */
const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** The account prefix lets the shell drop every private version at sign-out or account change. */
export function avatarOwnerKey(owner: string) {
  return [...getGetCurrentProfileAvatarQueryKey(), owner];
}

/** Only a canonical version from a signed-in profile or session enables a generated download. */
export function useSavedAvatar(owner: string | undefined, url: string | null | undefined) {
  const version =
    typeof url === "string"
      ? /^\/api\/v1\/current-profile-avatar\?v=([a-f0-9]{64})$/.exec(url)?.[1]
      : undefined;
  const query = useGetCurrentProfileAvatar(
    { v: version ?? "" },
    {
      query: {
        queryKey: [...avatarOwnerKey(owner ?? ""), version ?? ""],
        enabled: Boolean(owner && version),
        staleTime: Infinity,
        gcTime: 0,
      },
      request: { fileTypes: PICTURE_TYPES },
    },
  );
  return owner && version ? query.data : undefined;
}

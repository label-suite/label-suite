/**
 * Public entry of the account-profile feature (frontend-agent-rules F1): the
 * profile settings page's header, skeleton, sections and data hook.
 */
export type { AccountName, Notify, ProfileNotice } from "./notice";
export { ProfileHeader } from "./profile-header";
export { ProfileSections, type ProfileSectionsProps } from "./profile-sections";
export { ProfileSkeleton } from "./profile-skeleton";
export { useProfileData, type PreferencesState, type ProfileDataState } from "./use-profile-data";

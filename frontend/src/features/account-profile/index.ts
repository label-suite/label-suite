/**
 * Public entry of the account-profile feature (frontend-agent-rules F1): the
 * profile settings page's header, skeleton, sections, data hook and the two
 * Email change states with the hook that switches between them.
 */
export { EmailChangeView } from "./email-change-view";
export { EmailSentView } from "./email-sent-view";
export type { AccountName, Notify, ProfileNotice } from "./notice";
export { ProfileHeader } from "./profile-header";
export { ProfileSections, type ProfileSectionsProps } from "./profile-sections";
export { ProfileSkeleton } from "./profile-skeleton";
export { useEmailChange, type EmailChangeController } from "./use-email-change";
export { useProfileData, type PreferencesState, type ProfileDataState } from "./use-profile-data";

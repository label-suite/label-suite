/**
 * The app router (frontend-skeleton design D6; login-auth-guard ui-design
 * §頁面與路由, §元件樹 › 守門).
 *
 * The sign-in page, the Google callback, the register page, the
 * forgot-password page, the set-password page, the dashboard, the profile
 * settings page, the task list, the user management and role settings pages
 * (behind the system-admin guard) and `/` exist
 * in every build and go
 * through the page guards; the two verification-link landing pages and the
 * Google callback exist in every build outside the guards; the signed-in pages
 * are drawn inside the app shell (sidebar-nav D1, D4); any other path is
 * replaced by `/`, which redirects by session (U7, until 07-03's not-found
 * page). The two developer pages are added only when `import.meta.env.DEV` is
 * true and are not guarded; the workspace-tab fixtures are added in the same
 * branch but inside the guard and the shell. A production build replaces that flag with
 * `false`, so Vite drops the branch, the lazy page chunks and the page
 * namespaces they register.
 */
import { createBrowserRouter, Navigate, type RouteObject } from "react-router";

import {
  GOOGLE_CALLBACK_PATH,
  LANDING_PATH,
  LOGIN_PATH,
  PublicOnlyRoute,
  REGISTER_PATH,
  RESET_PASSWORD_PATH,
  RESET_REQUEST_PATH,
  RequireAuthRoute,
  RequireSystemAdminRoute,
  RootRedirect,
  VERIFY_EMAIL_CHANGE_PATH,
  VERIFY_EMAIL_PATH,
} from "@/features/auth";
import { WORKSPACE_TAB_SHORTCUT_GROUP } from "@/features/app-shell";
import { ANNOTATION_WORKSPACE_PATH } from "@/lib/annotation-address";
import {
  ANNOTATION_LIST_PATH,
  PROFILE_HREF,
  ROLE_SETTINGS_HREF,
  TASK_LIST_HREF,
  TASK_NEW_HREF,
  USER_MANAGEMENT_HREF,
} from "@/lib/route-paths";
import { AnnotationListPage } from "@/pages/annotation-annotation-list";
import { AnnotationWorkspacePage } from "@/pages/annotation-annotation-workspace";
import { ForgotPasswordPage } from "@/pages/account-forgot-password";
import { ProfilePage } from "@/pages/account-profile";
import { RoleSettingsPage } from "@/pages/admin-role-settings";
import { UserManagementPage } from "@/pages/admin-user-management";
import { LoginPage } from "@/pages/account-login";
import { RegisterPage } from "@/pages/account-register";
import { ResetPasswordPage } from "@/pages/account-reset-password";
import { VerifyEmailPage } from "@/pages/account-verify-email";
import { VerifyEmailChangePage } from "@/pages/account-verify-email-change";
import { DashboardPage } from "@/pages/dashboard";
import {
  devTabFixtureRoutes,
  registerDevTabFixtureText,
} from "@/pages/dev-tab-fixtures/fixture-routes";
import { GoogleCallbackPage } from "@/pages/google-callback";
import { TaskDetailPage } from "@/pages/task-management-task-detail";
import { TaskListPage } from "@/pages/task-management-task-list";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { ownNewEntries, watchTabHistory } from "./workspace-tabs/tab-history";

/** The router the app renders; RouterProvider takes it as is. */
export type AppRouter = ReturnType<typeof createBrowserRouter>;

/** The keys of the annotation workspace in the shortcut overview. */
const ANNOTATION_WORKSPACE_SHORTCUT_GROUP = {
  id: "annotationWorkspace",
  titleKey: "annotationWorkspace:shortcuts.group",
  shortcuts: [
    { keys: ["Alt", "←"], labelKey: "annotationWorkspace:shortcuts.previous" },
    { keys: ["Alt", "→"], labelKey: "annotationWorkspace:shortcuts.next" },
    { keys: ["Ctrl/Cmd", "S"], labelKey: "annotationWorkspace:shortcuts.save" },
    { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:shortcuts.submit" },
  ],
};

/** The developer-only routes: two lazy pages, outside the guards. */
function devRoutes(): RouteObject[] {
  return [
    {
      path: "/dev/health",
      lazy: async () => {
        const { DevHealthPage } = await import("@/pages/dev-health");
        return { Component: DevHealthPage };
      },
    },
    {
      path: "/dev/gallery",
      lazy: async () => {
        const { DevGalleryPage } = await import("@/pages/dev-gallery");
        return { Component: DevGalleryPage };
      },
    },
  ];
}

/**
 * The task management pages: the task list (task-list ui-design §頁面與路由)
 * and New Task, loaded on first use (task-new-basics design 決策 10).
 */
function taskManagementRoutes(): RouteObject[] {
  return [
    {
      path: TASK_LIST_HREF,
      element: <TaskListPage />,
      handle: {
        navKey: "taskManagement",
        // 07-02: no chip, one tab per view state (the six conditions); no unsaved work.
        workspaceTab: {
          kind: "taskList",
          title: "workspaceTabs.pageName.taskList",
          iconNavKey: "taskManagement",
          identity: "viewState",
          reportsUnsaved: false,
        },
      },
    },
    {
      path: TASK_NEW_HREF,
      // Loaded on first use: the page brings the dataset Worker and its rules.
      lazy: async () => {
        const { TaskNewPage } = await import("@/pages/task-management-task-new");
        return { Component: TaskNewPage };
      },
      handle: {
        navKey: "taskManagement",
        // 07-02: no chip, only ever one New Task tab, and it reports unsaved work.
        workspaceTab: {
          kind: "taskNew",
          title: "workspaceTabs.pageName.taskNew",
          iconNavKey: "taskManagement",
          identity: "single",
          reportsUnsaved: true,
        },
      },
    },
    {
      path: TASK_DETAIL_PATH,
      element: <TaskDetailPage />,
      handle: {
        navKey: "taskManagement",
        // 07-02 and task-detail-overview D2: the chip follows `ap_stage` (r<n>,
        // official, else Detail), the name falls back to the query's `task_id`,
        // one tab per view state; the settings tab will report unsaved work.
        workspaceTab: {
          kind: "taskDetail",
          title: {
            chip: {
              param: "ap_stage",
              values: { official: { key: "workspaceTabs.chip.official", tone: "primary" } },
              numbered: {
                prefix: "r",
                chip: { key: "workspaceTabs.chip.dryRun", tone: "warning" },
                name: "round",
              },
              fallback: { key: "workspaceTabs.chip.detail", tone: "neutral" },
            },
            kindNameKey: "workspaceTabs.kindName.taskDetail",
          },
          taskIdParam: { query: "task_id" },
          iconNavKey: "taskManagement",
          identity: "viewState",
          reportsUnsaved: true,
        },
      },
    },
  ];
}

/** The task detail page's path; `taskDetailHref` adds the task id to it. */
const TASK_DETAIL_PATH = "/task-management/task-detail";

/**
 * The annotation list (annotation-list-shell ui-design §頁面與路由): no chip, no
 * task name in the tab, one tab per full view state, and no unsaved work.
 * Its task is declared so that picking another one starts the page anew
 * (list-page-stays-mounted system-design §一條規則).
 */
function annotationListRoute(): RouteObject {
  return {
    path: ANNOTATION_LIST_PATH,
    element: <AnnotationListPage />,
    handle: {
      navKey: "annotation",
      workspaceTab: {
        kind: "annotationList",
        title: "workspaceTabs.pageName.annotationList",
        taskIdParam: { query: "task_id" },
        iconNavKey: "annotation",
        identity: "viewState",
        reportsUnsaved: false,
      },
    },
  };
}

/**
 * The annotation workspace (annotation-workspace-open ui-design §頁面與路由;
 * spec 07-02 Q23): one tab for a task and a role, whatever the stage and the
 * item. It is marked while an answer in it is not saved.
 */
function annotationWorkspaceRoute(): RouteObject {
  return {
    path: ANNOTATION_WORKSPACE_PATH,
    element: <AnnotationWorkspacePage />,
    handle: {
      navKey: "annotation",
      shortcutGroups: [ANNOTATION_WORKSPACE_SHORTCUT_GROUP],
      workspaceTab: {
        kind: "annotationWorkspace",
        title: {
          chip: {
            param: "role",
            values: {
              annotator: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
              reviewer: { key: "workspaceTabs.chip.review", tone: "info" },
            },
            fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
          },
          kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
        },
        taskIdParam: { query: "task_id" },
        iconNavKey: "annotation",
        identity: {
          params: [
            "task_id",
            { name: "role", values: ["annotator", "reviewer"], default: "annotator" },
          ],
        },
        reportsUnsaved: true,
      },
    },
  };
}

/**
 * The system administration pages, behind the system-admin guard
 * (user-management D11; role-settings ui-design §頁面與路由).
 */
function adminRoutes(): RouteObject {
  return {
    // Only system administrators get past this guard (user-management D11).
    element: <RequireSystemAdminRoute />,
    children: [
      {
        path: USER_MANAGEMENT_HREF,
        element: <UserManagementPage />,
        handle: {
          navKey: "systemAdmin",
          adminSubKey: "userManagement",
          // 07-01 S08: the page names the role itself, over any task role.
          roleIndicator: "systemAdmin",
          // The list parameters are its view state; it has no unsaved work.
          workspaceTab: {
            kind: "userManagement",
            title: "workspaceTabs.pageName.userManagement",
            iconNavKey: "systemAdmin",
            identity: "viewState",
            reportsUnsaved: false,
          },
        },
      },
      {
        path: ROLE_SETTINGS_HREF,
        element: <RoleSettingsPage />,
        handle: {
          navKey: "systemAdmin",
          adminSubKey: "roleSettings",
          roleIndicator: "systemAdmin",
          // 07-02: no chip, one tab per view state; the page never reports
          // unsaved work and never holds a leave (clarification Q1).
          workspaceTab: {
            kind: "roleSettings",
            title: "workspaceTabs.pageName.roleSettings",
            iconNavKey: "systemAdmin",
            identity: "viewState",
            reportsUnsaved: false,
          },
        },
      },
    ],
  };
}

/**
 * The routes of every build; `devShellRoutes` (the tab fixtures, development
 * only) join the dashboard under the signed-in shell.
 */
function appRoutes(devShellRoutes: RouteObject[]): RouteObject[] {
  return [
    {
      element: <PublicOnlyRoute />,
      children: [
        { path: LOGIN_PATH, element: <LoginPage /> },
        { path: REGISTER_PATH, element: <RegisterPage /> },
        { path: RESET_REQUEST_PATH, element: <ForgotPasswordPage /> },
        // Inside the guard: a signed-in visitor goes to the dashboard before the
        // page reads the link, so the link is not used (clarification D10).
        { path: RESET_PASSWORD_PATH, element: <ResetPasswordPage /> },
      ],
    },
    // Outside both guards: a signed-in visitor's link is handled too, and the
    // success must not be redirected away before its panel shows (spec 01-02 Q15).
    { path: VERIFY_EMAIL_PATH, element: <VerifyEmailPage /> },
    // Outside both guards: the Email-change link is the credential, and a
    // signed-in visitor's panel offers the way back to the profile (spec 01-04 Q24).
    { path: VERIFY_EMAIL_CHANGE_PATH, element: <VerifyEmailChangePage /> },
    // Outside both guards: a signed-in visitor finishing a Google link must not
    // be sent away; the page splits on the `state` prefix itself (design P-D5).
    { path: GOOGLE_CALLBACK_PATH, element: <GoogleCallbackPage /> },
    {
      element: <RequireAuthRoute />,
      children: [
        {
          // Every signed-in route lives in the shell and declares its sidebar item
          // (sidebar-nav D4) and its workspace tab (workspace-tabs D2).
          element: <AppShellLayout />,
          // Every signed-in page lists the Tabs shortcut group (workspace-tabs D8).
          handle: { shortcutGroups: [WORKSPACE_TAB_SHORTCUT_GROUP] },
          children: [
            {
              path: LANDING_PATH,
              element: <DashboardPage />,
              handle: {
                navKey: "dashboard",
                // workspace-tabs design D2: no chip, one tab per view state, no unsaved work.
                workspaceTab: {
                  kind: "dashboard",
                  title: "workspaceTabs.pageName.dashboard",
                  iconNavKey: "dashboard",
                  identity: "viewState",
                  reportsUnsaved: false,
                },
              },
            },
            {
              path: PROFILE_HREF,
              element: <ProfilePage />,
              handle: {
                navKey: "profile",
                // 07-02 Q2: the profile page never reports unsaved work.
                workspaceTab: {
                  kind: "profile",
                  title: "workspaceTabs.pageName.profile",
                  iconNavKey: "profile",
                  identity: "viewState",
                  reportsUnsaved: false,
                },
              },
            },
            ...taskManagementRoutes(),
            annotationListRoute(),
            annotationWorkspaceRoute(),
            adminRoutes(),
            ...devShellRoutes,
          ],
        },
      ],
    },
    { path: "/", element: <RootRedirect /> },
    { path: "*", element: <Navigate replace to="/" /> },
  ];
}

/**
 * Builds the browser router. Development mode adds the two developer pages,
 * outside the guards, and the tab fixtures, inside the signed-in shell, and
 * registers the fixtures' namespace now so their tabs have titles before any
 * fixture page loads (workspace-tabs design D9). AppRoot wraps every route,
 * so its session-check mark outlives the shell (design D6).
 */
export function createAppRouter(): AppRouter {
  if (import.meta.env.DEV) registerDevTabFixtureText();
  const routes = import.meta.env.DEV
    ? [...devRoutes(), ...appRoutes(devTabFixtureRoutes())]
    : appRoutes([]);
  // Before the router, which would otherwise hear of Back and Forward first.
  watchTabHistory();
  const router = createBrowserRouter([{ element: <AppRoot />, children: routes }]);
  ownNewEntries(router);
  return router;
}

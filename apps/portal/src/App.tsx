import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router';
import { mustSetUpTwoFactor, type Role } from '@team-impact/contracts';
import { Layout } from './Layout';
import { AthletePage } from './pages/recruiter/Athlete';
import { ListPage } from './pages/recruiter/List';
import { ListsPage } from './pages/recruiter/Lists';
import { SearchPage } from './pages/recruiter/Search';
import { ForgotPasswordPage } from './pages/ForgotPassword';
import { RecruiterSignUpPage } from './pages/RealAuth';
import { ResetPasswordPage } from './pages/ResetPassword';
import { DemoSignInPage } from './pages/DemoSignIn';
import { SignInPage } from './pages/SignIn';
import { AnnouncementsPage } from './pages/staff/Announcements';
import { CollegesPage } from './pages/staff/Colleges';
import { SignUpPage } from './pages/SignUp';
import { TermsUpdatePage } from './pages/TermsUpdate';
import { AccountPage, TwoFactorOffPage } from './pages/TwoFactor';
import { VerifiedPage } from './pages/Verified';
import { CommunitiesPage } from './pages/staff/Communities';
import { CompaniesPage } from './pages/staff/Companies';
import { EventsPage } from './pages/staff/Events';
import { ModerationPage } from './pages/staff/Moderation';
import { PostsPage } from './pages/staff/Posts';
import { RecruitersPage } from './pages/staff/Recruiters';
import { TeamsPage } from './pages/staff/Teams';
import { homeFor, isPortalRole, SessionProvider, useSession, DEMO_PATH } from './session';

/**
 * Signed out → sign-in; a role outside `allow` → its own home; a recruiter found with two-factor
 * sign-in off → a page saying so (a safety net: they always have it); terms changed since they
 * agreed → the new terms first. The API refuses those calls too; this only keeps people off pages
 * that would fail.
 */
const Guard = ({ allow, children }: { allow: Role[]; children: ReactNode }) => {
  const { me, mustAcceptTerms } = useSession();
  const location = useLocation();
  if (me === undefined) return null;
  if (!me || !isPortalRole(me.role)) {
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  if (!allow.includes(me.role)) return <Navigate to={homeFor(me.role)} replace />;
  // The API refuses everything but /me with `two_factor_required` for such a recruiter.
  if (mustSetUpTwoFactor(me)) return <TwoFactorOffPage />;
  if (mustAcceptTerms === undefined) return null;
  // The legal text changed since they last agreed: nothing else until they accept it (TI-107).
  if (mustAcceptTerms) return <TermsUpdatePage />;
  return children;
};

/**
 * "/sign-up": the mock API's request-access form, or a recruiter's real sign-up (staff accounts
 * are created by the server). Nothing until the flags say which.
 */
const SignUp = () => {
  const { flags } = useSession();
  if (!flags) return null;
  return flags.devSignIn ? <SignUpPage /> : <RecruiterSignUpPage />;
};

const Home = () => {
  const { me } = useSession();
  if (me === undefined) return null;
  return <Navigate to={me && isPortalRole(me.role) ? homeFor(me.role) : '/sign-in'} replace />;
};

/**
 * Recruiter pages before they moved under /recruiter: old links and bookmarks still land on the
 * same page, search filters (the query string) included.
 */
const Moved = ({ to }: { to: (id: string | undefined) => string }) => {
  const { id } = useParams();
  const { search } = useLocation();
  return <Navigate to={`${to(id)}${search}`} replace />;
};

export const AppRoutes = () => (
  <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/sign-in" element={<SignInPage />} />
    <Route path={DEMO_PATH} element={<DemoSignInPage />} />
    <Route path="/sign-up" element={<SignUp />} />
    {/* Where the API's emailed links land (docs/auth.md). */}
    <Route path="/verified" element={<VerifiedPage />} />
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    {/* Each role's section opens on its home; the guards below send anyone else to theirs. */}
    <Route path="/recruiter" element={<Navigate to={homeFor('recruiter')} replace />} />
    <Route path="/staff" element={<Navigate to={homeFor('staff')} replace />} />
    <Route path="/search" element={<Moved to={() => '/recruiter/search'} />} />
    <Route path="/lists" element={<Moved to={() => '/recruiter/lists'} />} />
    <Route path="/lists/:id" element={<Moved to={(id) => `/recruiter/lists/${id}`} />} />
    <Route path="/athletes/:id" element={<Moved to={(id) => `/recruiter/athletes/${id}`} />} />
    <Route
      element={
        <Guard allow={['recruiter', 'staff']}>
          <Layout />
        </Guard>
      }
    >
      <Route
        path="/recruiter/search"
        element={
          <Guard allow={['recruiter']}>
            <SearchPage />
          </Guard>
        }
      />
      <Route
        path="/recruiter/athletes/:id"
        element={
          <Guard allow={['recruiter']}>
            <AthletePage />
          </Guard>
        }
      />
      <Route
        path="/recruiter/lists"
        element={
          <Guard allow={['recruiter']}>
            <ListsPage />
          </Guard>
        }
      />
      <Route
        path="/recruiter/lists/:id"
        element={
          <Guard allow={['recruiter']}>
            <ListPage />
          </Guard>
        }
      />
      <Route
        path="/account"
        element={
          <Guard allow={['recruiter']}>
            <AccountPage />
          </Guard>
        }
      />
      <Route
        path="/staff/teams"
        element={
          <Guard allow={['staff']}>
            <TeamsPage />
          </Guard>
        }
      />
      <Route
        path="/staff/colleges"
        element={
          <Guard allow={['staff']}>
            <CollegesPage />
          </Guard>
        }
      />
      <Route
        path="/staff/announcements"
        element={
          <Guard allow={['staff']}>
            <AnnouncementsPage />
          </Guard>
        }
      />
      <Route
        path="/staff/posts"
        element={
          <Guard allow={['staff']}>
            <PostsPage />
          </Guard>
        }
      />
      <Route
        path="/staff/events"
        element={
          <Guard allow={['staff']}>
            <EventsPage />
          </Guard>
        }
      />
      <Route
        path="/staff/companies"
        element={
          <Guard allow={['staff']}>
            <CompaniesPage />
          </Guard>
        }
      />
      <Route
        path="/staff/recruiters"
        element={
          <Guard allow={['staff']}>
            <RecruitersPage />
          </Guard>
        }
      />
      <Route
        path="/staff/moderation"
        element={
          <Guard allow={['staff']}>
            <ModerationPage />
          </Guard>
        }
      />
      <Route
        path="/staff/communities"
        element={
          <Guard allow={['staff']}>
            <CommunitiesPage />
          </Guard>
        }
      />
    </Route>
    <Route path="*" element={<Home />} />
  </Routes>
);

/** Portal for recruiters and Team Impact staff (PRD §7, §9). */
export const App = () => (
  <SessionProvider>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </SessionProvider>
);

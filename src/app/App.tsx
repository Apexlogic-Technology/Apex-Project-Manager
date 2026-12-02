import { lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { Shell } from './components/Shell'
import { Spinner, ToastProvider } from './components/ui'
import { ApiError, useMe } from './lib/api'
import { ChangeInitialPassword, ResetPassword, SetupNeeded, SignIn } from './pages/SignIn'

const Overview = lazy(() => import('./pages/Overview').then((module) => ({ default: module.Overview })))
const Projects = lazy(() => import('./pages/Projects').then((module) => ({ default: module.Projects })))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail').then((module) => ({ default: module.ProjectDetail })))
const Board = lazy(() => import('./pages/Board').then((module) => ({ default: module.Board })))
const Documents = lazy(() => import('./pages/Documents').then((module) => ({ default: module.Documents })))
const Risks = lazy(() => import('./pages/Risks').then((module) => ({ default: module.Risks })))
const Clients = lazy(() => import('./pages/Clients').then((module) => ({ default: module.Clients })))
const Settings = lazy(() => import('./pages/Settings').then((module) => ({ default: module.Settings })))
const PortalHome = lazy(() => import('./pages/Portal').then((module) => ({ default: module.PortalHome })))
const PortalProjectPage = lazy(() => import('./pages/Portal').then((module) => ({ default: module.PortalProjectPage })))
const AccountSecurity = lazy(() => import('./pages/AccountSecurity').then((module) => ({ default: module.AccountSecurity })))
const TimeInvoices = lazy(() => import('./pages/TimeInvoices').then((module) => ({ default: module.TimeInvoices })))
const Services = lazy(() => import('./pages/Services').then((module) => ({ default: module.Services })))
const Reports = lazy(() => import('./pages/Reports').then((module) => ({ default: module.Reports })))
const Marketing = lazy(() => import('./pages/Marketing').then((module) => ({ default: module.Marketing })))
const Messages = lazy(() => import('./pages/Messages').then((module) => ({ default: module.Messages })))
const PortalMessages = lazy(() => import('./pages/PortalMessages').then((module) => ({ default: module.PortalMessages })))
const PortalInvoices = lazy(() => import('./pages/PortalInvoices').then((module) => ({ default: module.PortalInvoices })))

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
})

function Gate() {
  const me = useMe()
  if (window.location.pathname === '/reset-password') return <ResetPassword />
  if (me.isLoading) {
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    )
  }
  if (me.error instanceof ApiError) {
    if (me.error.status === 401) return <SignIn />
    if (me.error.status === 503) return <SetupNeeded message={me.error.message} />
  }
  if (me.error) return <SetupNeeded message={me.error.message} />
  if (me.data?.user.passwordResetRequired) return <ChangeInitialPassword />

  // Client accounts live in the portal only: no internal pages are mounted for
  // them, so a stale bookmark cannot render the delivery workspace.
  if (me.data?.membership.role === 'client') {
    return (
      <Suspense fallback={<div className="grid h-full place-items-center"><Spinner /></div>}>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<PortalHome />} />
            <Route path="projects/:id" element={<PortalProjectPage />} />
            <Route path="messages" element={<PortalMessages />} />
            <Route path="invoices" element={<PortalInvoices />} />
            <Route path="security" element={<AccountSecurity />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    )
  }

  return (
    <Suspense fallback={<div className="grid h-full place-items-center"><Spinner /></div>}>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Overview />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:id" element={<ProjectDetail />} />
          <Route path="board" element={<Board />} />
          <Route path="documents" element={<Documents />} />
          <Route path="risks" element={<Risks />} />
          <Route path="clients" element={<Clients />} />
          <Route path="messages" element={<Messages />} />
          <Route path="settings" element={<Settings />} />
          <Route path="security" element={<AccountSecurity />} />
          <Route path="time" element={<TimeInvoices />} />
          <Route path="services" element={<Services />} />
          <Route path="reports" element={<Reports />} />
          <Route path="marketing" element={<Marketing />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BrowserRouter>
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}

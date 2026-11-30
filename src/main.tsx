import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PostHogProvider } from 'posthog-js/react'
import { getClient } from '@empoweredvote/analytics'
import { AppErrorBoundary } from '@empoweredvote/analytics/react'
import { initAnalytics } from './lib/analytics'
import './index.css'
import App from './App.tsx'

initAnalytics()

const root = createRoot(document.getElementById('root')!)

// Local development only: the local copy of the sign-in page (security audit
// F6-04). The real sign-in page never sends anyone back to localhost, so in dev
// "Sign in" opens this page instead. `import.meta.env.DEV` is false in a build,
// so the build drops this branch and never contains the page.
if (import.meta.env.DEV && window.location.pathname === '/dev-sign-in') {
  import('@empoweredvote/ev-ui/dev-sign-in').then(({ DevSignIn }) => {
    root.render(<DevSignIn />)
  })
} else root.render(
  <StrictMode>
    <PostHogProvider client={getClient()}>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </PostHogProvider>
  </StrictMode>,
)

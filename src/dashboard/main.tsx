import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider, useAuth } from './auth.tsx';
import { NavRail } from './components/NavRail.tsx';
import { ComposerProvider } from './composer.tsx';
import { RealtimeProvider } from './realtime.tsx';
import { RouterProvider, useRoute } from './router.tsx';
import { Inbox } from './screens/Inbox.tsx';
import { SettingsScreen } from './screens/Settings.tsx';
import { CheckingScreen, SignInScreen } from './screens/SignIn.tsx';
import { SiteEditorScreen } from './screens/SiteEditor.tsx';
import { WebsitesScreen } from './screens/Websites.tsx';
import { ThemeProvider } from './theme.tsx';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
      refetchOnReconnect: false,
    },
  },
});

function ScrollPage({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>;
}

function AppShell() {
  const route = useRoute();
  let content: ReactNode;
  if (route.name === 'sites') {
    content = (
      <ScrollPage>
        <WebsitesScreen />
      </ScrollPage>
    );
  } else if (route.name === 'site-new') {
    content = (
      <ScrollPage>
        <SiteEditorScreen siteId={null} />
      </ScrollPage>
    );
  } else if (route.name === 'site') {
    content = (
      <ScrollPage>
        <SiteEditorScreen siteId={route.id} />
      </ScrollPage>
    );
  } else if (route.name === 'settings') {
    content = (
      <ScrollPage>
        <SettingsScreen />
      </ScrollPage>
    );
  } else {
    content = <Inbox chatId={route.name === 'chat' ? route.id : null} />;
  }

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground md:flex-row">
      <NavRail />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {content}
      </main>
    </div>
  );
}

function AuthenticatedApp() {
  return (
    <RealtimeProvider>
      <ComposerProvider>
        <AppShell />
      </ComposerProvider>
    </RealtimeProvider>
  );
}

function AuthGate() {
  const { status } = useAuth();
  if (status === 'checking') return <CheckingScreen />;
  if (status === 'signed-out') return <SignInScreen />;
  return <AuthenticatedApp />;
}

function App() {
  return (
    <ThemeProvider>
      <TooltipProvider>
        <QueryClientProvider client={queryClient}>
          <RouterProvider>
            <AuthProvider>
              <AuthGate />
            </AuthProvider>
          </RouterProvider>
        </QueryClientProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

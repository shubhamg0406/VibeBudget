import {StrictMode, useState} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SelfHostSetup } from './components/SelfHostSetup';
import { UpdateBar } from "./components/UpdateBar";
import { watchForUpdates, watchForWork } from "./appUpdate";

async function bootstrap() {
  let FirebaseProviderImport: React.FC<{ children: React.ReactNode }> | null = null;

  if (import.meta.env.VITE_TEST_MODE === "mock") {
    const providerModule = await import("./testing/mockSupabase");
    FirebaseProviderImport = providerModule.SupabaseProvider;
  } else {
    const providerModule = await import("./contexts/SupabaseContext");
    FirebaseProviderImport = providerModule.SupabaseProvider;
  }

  const FireProvider = FirebaseProviderImport!;

  function AppShell() {
    const [mode, setMode] = useState<"setup" | "app">("app");

    if (mode === "setup") {
      return (
        <ErrorBoundary>
          <SelfHostSetup
            onComplete={() => setMode("app")}
          />
        </ErrorBoundary>
      );
    }

    return (
      <ErrorBoundary>
        <FireProvider>
          <App />
        </FireProvider>
      </ErrorBoundary>
    );
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </StrictMode>,
  );
}

bootstrap();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const isBusy = watchForWork();
  // Its own root, so it also shows when the app itself failed to start.
  const bar = createRoot(document.body.appendChild(document.createElement("div")));
  window.addEventListener("load", () => {
    void watchForUpdates(navigator.serviceWorker, {
      isBusy,
      reload: () => window.location.reload(),
      offer: (accept) => bar.render(<UpdateBar onReload={accept} onLater={() => bar.render(null)} />),
    }).catch((error) => console.error("Could not check for a new version", error));
  });
}

import { Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import App from "./App.jsx";
import "./index.css";
import { store } from "./store/store.js";
import { initPwaInstallListener } from "./utils/pwaInstall.js";

const IS_PUBLIC_ONLY = import.meta.env.VITE_PUBLIC_ONLY === "true";
const BackendControlWebsite = IS_PUBLIC_ONLY
  ? null
  : lazy(() =>
      import("./components/BackendControlWebsite.jsx").then((m) => ({
        default: m.BackendControlWebsite
      }))
    );

function isBackendPath(pathname) {
  return pathname.startsWith("/admin") || pathname.startsWith("/backend");
}

function RootRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (to) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, "", to);
      setPathname(to);
    }
  };

  if (!IS_PUBLIC_ONLY && BackendControlWebsite && isBackendPath(pathname)) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
            <div className="w-8 h-8 border-2 border-light-primary border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <BackendControlWebsite onNavigateStorefront={() => navigate("/")} />
      </Suspense>
    );
  }

  return <App />;
}

if (
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  !isBackendPath(window.location.pathname)
) {
  initPwaInstallListener();
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <RootRouter />
  </Provider>
);

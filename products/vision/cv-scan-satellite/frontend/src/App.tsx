import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import SuiteNav from "./components/SuiteNav";
import Index from "./pages/Index";
import { lazy, Suspense } from "react";

const VenuesPage = lazy(() => import("./pages/VenuesPage"));
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
        <div className="flex h-screen flex-col overflow-hidden bg-background">
          <SuiteNav />
          <div className="min-h-0 flex-1 overflow-hidden">
            <Suspense fallback={<p role="status" className="p-4 text-sm">Opening venue maps…</p>}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/venues" element={<VenuesPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </div>
        </div>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

import { Switch, Route, Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppProvider } from "@/lib/app";
import { Shell } from "@/components/Shell";
import { CallManager } from "@/components/CallManager";
import Overview from "@/pages/Overview";
import { HospitalList, HospitalDetail } from "@/pages/Hospitals";
import Procedures from "@/pages/Procedures";
import Monitor from "@/pages/Monitor";
import Supplies from "@/pages/Supplies";
import Funding from "@/pages/Funding";
import Surveillance from "@/pages/Surveillance";
import Feedback from "@/pages/Feedback";
import Triage from "@/pages/Triage";
import Care from "@/pages/Care";
import Messages from "@/pages/Messages";
import Assessments from "@/pages/Assessments";
import Trust from "@/pages/Trust";
import Sharing from "@/pages/Sharing";
import Command from "@/pages/Command";
import Security from "@/pages/Security";
import AiEngine from "@/pages/AiEngine";

function AppRouter() {
  return (
    <Switch>
      <Route path="/" component={Overview} />
      <Route path="/hospitals" component={HospitalList} />
      <Route path="/hospitals/:id" component={HospitalDetail} />
      <Route path="/procedures" component={Procedures} />
      <Route path="/monitor" component={Monitor} />
      <Route path="/supplies" component={Supplies} />
      <Route path="/funding" component={Funding} />
      <Route path="/surveillance" component={Surveillance} />
      <Route path="/feedback" component={Feedback} />
      <Route path="/triage" component={Triage} />
      <Route path="/care" component={Care} />
      <Route path="/messages" component={Messages} />
      <Route path="/assessments" component={Assessments} />
      <Route path="/trust" component={Trust} />
      <Route path="/sharing" component={Sharing} />
      <Route path="/command" component={Command} />
      <Route path="/security" component={Security} />
      <Route path="/ai" component={AiEngine} />
      <Route component={NotFound} />
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppProvider>
          <Toaster />
          <Router hook={useHashLocation}>
            <Shell><AppRouter /></Shell>
          </Router>
          <CallManager />
        </AppProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

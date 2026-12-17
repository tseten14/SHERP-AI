/**
 * The role chooser.
 *
 * Switches between roles — field officer, MRV officer, senior decision-maker and
 * so on — changing which screens and actions are offered.
 */
import { useLocation, useNavigate } from "react-router-dom";
import { useCurrentRole, ALL_ROLES, type AppRole } from "@/hooks/use-current-role";
import { getDefaultRoute } from "@/lib/role-capabilities";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ShieldOff } from "lucide-react";
import { toast } from "sonner";

export function RoleSwitcher() {
  const { user, activeRole, grantRole, isReadOnly } = useCurrentRole();
  const navigate = useNavigate();
  const location = useLocation();

  if (!user) return null;

  const switchRole = (role: AppRole) => {
    grantRole(role);
    const meta = ALL_ROLES.find((r) => r.id === role);
    toast.success(`Switched to ${meta?.label ?? role}`, {
      description: meta?.description,
    });

    const defaultRoute = getDefaultRoute(role);
    const onDashboard = location.pathname === "/dashboard" || location.pathname === "/ndc";

    if (role === "FieldOfficer" || role === "MinistryDeliveryOfficer" || role === "ProjectDeveloper") {
      navigate("/report");
    } else if (role === "MRVOfficer") {
      navigate("/check");
    } else if (role === "Admin" && !location.pathname.startsWith("/admin")) {
      navigate("/admin");
    } else if (role === "SeniorDecisionMaker" && !onDashboard) {
      navigate(defaultRoute);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {isReadOnly() && (
        <Badge variant="outline" className="h-5 text-[9px] gap-1 border-muted-foreground/40">
          <ShieldOff className="h-2.5 w-2.5" /> Read-only
        </Badge>
      )}
      <Select value={activeRole ?? ""} onValueChange={(v) => switchRole(v as AppRole)}>
        {/* Narrower on phones. This sits pinned to the right of the nav bar, and
            at a fixed 180px it took nearly half a 390px screen, squeezing the
            navigation links into the sliver left over. */}
        <SelectTrigger
          className="w-[150px] sm:w-[180px] h-10 text-xs"
          aria-label="Switch active role"
        >
          <SelectValue placeholder="Select role…" />
        </SelectTrigger>
        <SelectContent>
          {ALL_ROLES.map((meta) => (
            <SelectItem key={meta.id} value={meta.id}>
              <span className="text-xs">{meta.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

    </div>
  );
}

import { DashboardLayout } from "@/components/DashboardLayout";
import GenerateJsSection from "@/components/GenerateJsSection";
import PermissionKeysDiagnostic from "@/components/admin/PermissionKeysDiagnostic";
import ForceTeamMgmtTest from "@/components/admin/ForceTeamMgmtTest";
import ClonePermissionsTool from "@/components/admin/ClonePermissionsTool";

export default function AdminToolsPage() {
  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Logos</h1>
          <p className="text-muted-foreground">Genera y copia el script de logos para pegarlo en GHL.</p>
        </div>
        <GenerateJsSection />
        <ClonePermissionsTool />
        <PermissionKeysDiagnostic />
        <ForceTeamMgmtTest />
      </div>
    </DashboardLayout>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Wrench, Loader2, CheckCircle2, XCircle, AlertTriangle, SkipForward, ShieldAlert, RefreshCw, Copy, Mail, FileText, Zap } from "lucide-react";
import { toast } from "sonner";

interface StepResult {
  step: string;
  status: "success" | "error" | "skipped" | "warning";
  message: string;
  data?: any;
}

interface DiagnosisResult {
  classicPermissionActive: boolean;
  userIsAgencyAdmin: boolean;
  enhancedSecurityBlocking: boolean;
  granularRoleBlocking: boolean | null;
  automatable: boolean;
  isOwnerToken?: boolean;
  hasCompanyWriteScope?: boolean;
  summary: string;
  scopesAssignedToOnly?: string[];
  manualFixInstructions?: string;
  needsReconnect?: boolean;
}

const statusConfig = {
  success: { icon: CheckCircle2, color: "text-green-500", badge: "bg-green-100 text-green-800" },
  error: { icon: XCircle, color: "text-destructive", badge: "bg-red-100 text-red-800" },
  warning: { icon: AlertTriangle, color: "text-yellow-500", badge: "bg-yellow-100 text-yellow-800" },
  skipped: { icon: SkipForward, color: "text-muted-foreground", badge: "bg-muted text-muted-foreground" },
};

export default function RepairPermissionsTool() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [recreating, setRecreating] = useState(false);
  const [deepFixing, setDeepFixing] = useState(false);
  const [steps, setSteps] = useState<StepResult[] | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnosisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRecreateConfirm, setShowRecreateConfirm] = useState(false);
  const [newPassword, setNewPassword] = useState<string | null>(null);
  const [effectiveState, setEffectiveState] = useState<"active" | "blocked_external" | null>(null);
  const [blockReason, setBlockReason] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const navigate = useNavigate();

  const resetState = () => {
    setSteps(null);
    setDiagnosis(null);
    setError(null);
    setNewPassword(null);
    setEffectiveState(null);
    setBlockReason(null);
    setEmailSent(false);
    setNeedsReconnect(false);
  };

  const handleRepair = async () => {
    if (!email.trim()) return;
    setLoading(true);
    resetState();

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setError("No hay sesión activa."); setLoading(false); return; }

      const { data, error: fnError } = await supabase.functions.invoke("repair-user-permissions", {
        body: { email: email.trim() },
      });

      if (fnError) {
        setError(fnError.message || "Error al ejecutar la reparación.");
      } else if (data?.error) {
        setError(data.error);
      } else {
        if (data?.steps) setSteps(data.steps);
        if (data?.diagnosis) {
          setDiagnosis(data.diagnosis);
          setNeedsReconnect(data.diagnosis.needsReconnect || false);
        }
        if (data?.effective_state) setEffectiveState(data.effective_state);
        if (data?.block_reason) setBlockReason(data.block_reason);
      }
    } catch (e: any) {
      setError(e.message || "Error inesperado.");
    }

    setLoading(false);
  };

  const handleRecreate = async (skipConfirm = false) => {
    if (!email.trim()) return;
    if (!skipConfirm) { setShowRecreateConfirm(true); return; }
    setRecreating(true);
    resetState();
    setShowRecreateConfirm(false);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setError("No hay sesión activa."); setRecreating(false); return; }

      const { data, error: fnError } = await supabase.functions.invoke("recreate-ghl-user", {
        body: { email: email.trim() },
      });

      if (fnError) {
        setError(fnError.message || "Error al recrear usuario.");
      } else if (data?.error) {
        setError(data.error);
      } else {
        if (data?.steps) setSteps(data.steps);
        if (data?.newPassword) setNewPassword(data.newPassword);
        if (data?.effective_state) setEffectiveState(data.effective_state);
        if (data?.block_reason) setBlockReason(data.block_reason);
        if (data?.emailSent) setEmailSent(true);
        if (data?.needsReconnect) setNeedsReconnect(true);
        toast.success("Usuario recreado con permisos completos");
      }
    } catch (e: any) {
      setError(e.message || "Error inesperado.");
    }

    setRecreating(false);
  };

  const handleDeepFix = async () => {
    if (!email.trim()) return;
    setDeepFixing(true);
    resetState();

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setError("No hay sesión activa."); setDeepFixing(false); return; }

      const { data, error: fnError } = await supabase.functions.invoke("force-transfer-permissions", {
        body: { email: email.trim() },
      });

      if (fnError) {
        setError(fnError.message || "Error en Reparación Total.");
      } else if (data?.error) {
        setError(data.error);
      } else {
        if (data?.steps) setSteps(data.steps);
        if (data?.diagnosis) setDiagnosis(data.diagnosis);
        if (data?.effective_state) setEffectiveState(data.effective_state);
        if (data?.block_reason) setBlockReason(data.block_reason);
        toast.success("Reparación Total ejecutada");
      }
    } catch (e: any) {
      setError(e.message || "Error inesperado.");
    }

    setDeepFixing(false);
  };

  const copyPassword = () => {
    if (newPassword) {
      navigator.clipboard.writeText(newPassword);
      toast.success("Contraseña copiada al portapapeles");
    }
  };

  const copyTechnicalReport = () => {
    const report = {
      timestamp: new Date().toISOString(),
      email: email.trim(),
      effective_state: effectiveState,
      block_reason: blockReason,
      diagnosis,
      steps: steps?.map(s => ({ step: s.step, status: s.status, message: s.message })),
    };
    navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    toast.success("Reporte técnico copiado");
  };

  const blockReasonLabels: Record<string, string> = {
    granular_roles: "GHL sobreescribe permisos con Granular Team Roles. Usa 'Reparación Total'.",
    granular_roles_missing_transfer_scope: "Granular Team Roles activo sin scope de transferencia. Usa 'Reparación Total'.",
    enhanced_security: "Enhanced Security de GHL bloquea cambios. Desactívalo en GHL Dashboard.",
    classic_permission_failed: "El permiso clásico no se activó correctamente. Usa 'Forzar Permisos'.",
    permission_reverted: "GHL revirtió el permiso después de aplicarlo. Usa 'Reparación Total'.",
    restrict_sub_account: "restrictSubAccount sigue activo. Usa 'Reparación Total'.",
    not_agency_admin: "El usuario no es agency/admin. Usa 'Forzar Permisos' y luego 'Reparación Total'.",
    unknown: "Bloqueo por causa desconocida. Ejecuta 'Reparación Total'.",
  };

  const busy = loading || recreating || deepFixing;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wrench className="h-5 w-5" />
          Reparar Permisos de Usuario GHL
        </CardTitle>
        <CardDescription>
          Diagnostica, repara, fuerza recreación y ejecuta reparación total para limpiar bloqueos granulares.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Input
            placeholder="usuario@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleRepair()}
            disabled={busy}
            className="min-w-[280px] flex-1"
          />
          <Button onClick={handleRepair} disabled={busy || !email.trim()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Diagnosticar"}
          </Button>
          <Button
            variant="destructive"
            onClick={() => handleRecreate(false)}
            disabled={busy || !email.trim()}
            title="Elimina y recrea el usuario con todos los permisos + envía credenciales"
          >
            {recreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="h-4 w-4 mr-1" /> Forzar Permisos</>}
          </Button>
          <Button
            variant="secondary"
            onClick={handleDeepFix}
            disabled={busy || !email.trim()}
            title="Reintenta múltiples estrategias incluyendo limpieza de scopes granulares"
          >
            {deepFixing ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Zap className="h-4 w-4 mr-1" /> Reparación Total</>}
          </Button>
        </div>

        {error && (
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {steps?.some(s => s.step === "Override detectado") && (
          <div className="rounded-lg border p-3 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            <span className="font-semibold text-sm">
              Override activo para este usuario — se fuerzan permisos críticos en todos los flujos.
            </span>
          </div>
        )}

        {effectiveState && (
          <div className={`rounded-lg border-2 p-4 space-y-2 ${
            effectiveState === "active"
              ? "border-green-500 bg-green-50 dark:bg-green-950/30"
              : "border-yellow-500 bg-yellow-50 dark:bg-yellow-950/30"
          }`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {effectiveState === "active" ? (
                  <CheckCircle2 className="h-6 w-6 text-green-600" />
                ) : (
                  <AlertTriangle className="h-6 w-6 text-yellow-600" />
                )}
                <span className="font-bold text-lg">
                  {effectiveState === "active"
                    ? "✅ Transferencias Activas"
                    : "⚠️ Bloqueado Externamente"}
                </span>
              </div>
              <Button size="sm" variant="outline" onClick={copyTechnicalReport} title="Copiar reporte técnico">
                <FileText className="h-4 w-4 mr-1" /> Copiar Reporte
              </Button>
            </div>
            {effectiveState === "active" ? (
              <p className="text-sm text-green-800 dark:text-green-300">
                Sub-Account Transfers confirmado activo por la API de GHL.
              </p>
            ) : (
              <p className="text-sm text-yellow-800 dark:text-yellow-300">
                <strong>Razón:</strong> {blockReasonLabels[blockReason || "unknown"] || blockReason}
              </p>
            )}
            {emailSent && (
              <div className="flex items-center gap-1 text-sm text-green-700 dark:text-green-400">
                <Mail className="h-4 w-4" /> Credenciales enviadas al correo del usuario.
              </div>
            )}
          </div>
        )}

        {newPassword && (
          <div className="rounded-lg border-2 border-green-500/50 bg-green-50 dark:bg-green-950/20 p-4 space-y-2">
            <p className="font-semibold text-sm">🔑 Nueva contraseña generada</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted px-3 py-2 rounded text-sm font-mono">{newPassword}</code>
              <Button size="sm" variant="outline" onClick={copyPassword}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {emailSent
                ? "Las credenciales también fueron enviadas al correo del usuario."
                : "Guarda esta contraseña. El usuario la necesitará para iniciar sesión."}
            </p>
          </div>
        )}

        {diagnosis && (
          <div className={`rounded-lg border-2 p-4 space-y-3 ${
            diagnosis.automatable ? "border-green-500/50 bg-green-50 dark:bg-green-950/20" : "border-yellow-500/50 bg-yellow-50 dark:bg-yellow-950/20"
          }`}>
            <div className="flex items-center gap-2">
              <ShieldAlert className={`h-5 w-5 ${diagnosis.automatable ? "text-green-600" : "text-yellow-600"}`} />
              <span className="font-semibold text-sm">Diagnóstico</span>
            </div>
            <p className="text-sm">{diagnosis.summary}</p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <DiagnosisItem label="Permiso clásico API" ok={diagnosis.classicPermissionActive} />
              <DiagnosisItem label="Usuario agency/admin" ok={diagnosis.userIsAgencyAdmin} />
              <DiagnosisItem label="Enhanced Security" ok={!diagnosis.enhancedSecurityBlocking} invertLabel />
              <DiagnosisItem
                label="Roles granulares"
                ok={diagnosis.granularRoleBlocking === false}
                unknown={diagnosis.granularRoleBlocking === null}
              />
              {diagnosis.isOwnerToken !== undefined && (
                <DiagnosisItem label="Token de Owner" ok={diagnosis.isOwnerToken} />
              )}
              {diagnosis.hasCompanyWriteScope !== undefined && (
                <DiagnosisItem label="Scope companies.write" ok={diagnosis.hasCompanyWriteScope} />
              )}
            </div>
          </div>
        )}

        {steps && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Detalle paso a paso</p>
            {steps.map((step, i) => {
              const config = statusConfig[step.status];
              const Icon = config.icon;
              return (
                <div key={i} className="rounded-lg border p-3 space-y-1">
                  <div className="flex items-center gap-2">
                    <Icon className={`h-4 w-4 shrink-0 ${config.color}`} />
                    <span className="font-medium text-sm">{step.step}</span>
                    <Badge variant="outline" className={`ml-auto text-xs ${config.badge}`}>
                      {step.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground ml-6">{step.message}</p>
                  {step.data && (
                    <pre className="ml-6 mt-1 text-xs bg-muted p-2 rounded overflow-x-auto">
                      {JSON.stringify(step.data, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <AlertDialog open={showRecreateConfirm} onOpenChange={setShowRecreateConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Recrear usuario en GHL</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <p>
                Esta acción <strong>eliminará</strong> al usuario <strong>{email}</strong> de GoHighLevel y lo
                <strong> recreará</strong> como agency/admin con todos los permisos incluyendo Sub-Account Transfers.
              </p>
              <p className="text-destructive font-medium">
                Se generará una nueva contraseña y se enviará automáticamente por email.
              </p>
              <p>¿Deseas continuar?</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleRecreate(true)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Sí, recrear usuario
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function DiagnosisItem({ label, ok, unknown, invertLabel }: { label: string; ok: boolean; unknown?: boolean; invertLabel?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      {unknown ? (
        <span className="text-yellow-500">❓</span>
      ) : ok ? (
        <span className="text-green-600">✅</span>
      ) : (
        <span className="text-red-500">❌</span>
      )}
      <span className="text-muted-foreground">{label}</span>
    </div>
  );
}

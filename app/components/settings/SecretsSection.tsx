"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useSite } from "@/app/context/SiteContext";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { PlusCircle, Trash2, Eye, EyeOff, Key } from "@/app/components/ui/icons";
import { useToast } from "@/app/components/ui/use-toast";
import { SectionCard } from "@/app/components/ui/section-card";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { EmptyCard } from "@/app/components/ui/empty-card";
import { Alert, AlertDescription } from "@/app/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/app/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { useLocalization } from "@/app/context/LocalizationContext";
import { SettingsSecretsLoadingRows } from "./settings-loading";

interface SiteSecret {
  id: string;
  name: string;
  provider: string;
  use_case: string;
  created_at: string;
}

function errorMessage(error: unknown): string {
  return error && typeof error === "object" && "message" in error
    ? String(error.message)
    : String(error);
}

async function readSecrets(siteId: string, instanceId?: string): Promise<SiteSecret[]> {
  const supabase = createClient();
  let query = supabase.from("site_secrets")
    .select("id, name, provider, use_case, created_at")
    .eq("site_id", siteId);
  query = instanceId ? query.eq("instance_id", instanceId) : query.is("instance_id", null);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export function SecretsSection({ instanceId }: { instanceId?: string }) {
  const { currentSite } = useSite();
  return <ScopedSecretsSection key={`${currentSite?.id ?? ""}:${instanceId ?? ""}`} siteId={currentSite?.id} instanceId={instanceId} />;
}

function ScopedSecretsSection({ siteId, instanceId }: { siteId?: string; instanceId?: string }) {
  const { t } = useLocalization();
  const { toast } = useToast();
  const [secrets, setSecrets] = useState<SiteSecret[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [secretToDelete, setSecretToDelete] = useState<SiteSecret | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    provider: "",
    useCase: "",
    secretValue: "",
  });

  const [showValues, setShowValues] = useState<Record<string, boolean>>({});
  const [decryptedValues, setDecryptedValues] = useState<
    Record<string, string>
  >({});

  const loadSecrets = useCallback(() => {
    if (!siteId) return;
    setLoading(true);
    setLoadFailed(false);
    return readSecrets(siteId, instanceId).then(setSecrets).catch((error: unknown) => {
      setLoadFailed(true);
      console.error("Error loading secrets:", error);
      toast({
        title: "Error loading secrets",
        description: errorMessage(error),
        variant: "destructive",
      });
    }).finally(() => {
      setLoading(false);
    });
  }, [siteId, instanceId, toast]);

  useEffect(() => {
    if (siteId) {
      void loadSecrets();
    }
  }, [siteId, loadSecrets]);

  const handleSaveSecret = async () => {
    if (!siteId) return;
    if (
      !formData.name ||
      !formData.provider ||
      !formData.useCase ||
      !formData.secretValue
    ) {
      toast({
        title: "Missing fields",
        description: "Please fill out all fields",
        variant: "destructive",
      });
      return;
    }

    try {
      const response = await fetch("/api/secrets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "store",
          siteId,
          instanceId: instanceId,
          name: formData.name,
          provider: formData.provider,
          useCase: formData.useCase,
          secretValue: formData.secretValue,
        }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to save secret");
      }

      toast({
        title: "Secret saved",
        description: "The secret has been securely stored.",
      });

      setFormData({ name: "", provider: "", useCase: "", secretValue: "" });
      setIsDialogOpen(false);
      setLoading(true);
      loadSecrets();
    } catch (error: unknown) {
      toast({
        title: "Error saving secret",
        description: errorMessage(error),
        variant: "destructive",
      });
    }
  };

  const handleDeleteSecret = async (secret: SiteSecret) => {
    if (!siteId) return;

    try {
      const response = await fetch("/api/secrets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "delete",
          siteId,
          instanceId: instanceId,
          provider: secret.provider,
          useCase: secret.use_case,
        }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to delete secret");
      }

      toast({
        title: "Secret deleted",
        description: "The secret has been removed.",
      });

      setLoading(true);
      loadSecrets();
    } catch (error: unknown) {
      toast({
        title: "Error deleting secret",
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setSecretToDelete(null);
      setDeleteModalOpen(false);
    }
  };

  const toggleSecretVisibility = async (secret: SiteSecret) => {
    const isVisible = showValues[secret.id];

    if (isVisible) {
      setShowValues((prev) => ({ ...prev, [secret.id]: false }));
      return;
    }

    if (decryptedValues[secret.id]) {
      setShowValues((prev) => ({ ...prev, [secret.id]: true }));
      return;
    }

    try {
      const response = await fetch("/api/secrets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "retrieve",
          siteId,
          instanceId: instanceId,
          provider: secret.provider,
          useCase: secret.use_case,
        }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to retrieve secret");
      }

      const { secretValue } = await response.json();

      setDecryptedValues((prev) => ({ ...prev, [secret.id]: secretValue }));
      setShowValues((prev) => ({ ...prev, [secret.id]: true }));
    } catch (error: unknown) {
      toast({
        title: "Error retrieving secret",
        description: errorMessage(error),
        variant: "destructive",
      });
    }
  };

  return (
    <div id="secrets" className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            {t("settings.nav.secrets") || "Environment Variables & Secrets"}
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t("settings.secrets.description") ||
              "Manage sensitive keys used by integrations and runtime environments."}
          </p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm" type="button" disabled={!siteId}>
              <PlusCircle className="mr-2 h-4 w-4" />
              Add Secret
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Secret</DialogTitle>
              <DialogDescription>
                This secret will be encrypted and securely stored.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Environment Variable Name</Label>
                <Input
                  placeholder="e.g. STRIPE_API_KEY"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Provider</Label>
                <Input
                  placeholder="e.g. stripe, openai, custom"
                  value={formData.provider}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      provider: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Use Case</Label>
                <Input
                  placeholder="e.g. payments, llm"
                  value={formData.useCase}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      useCase: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Secret Value</Label>
                <Input
                  type="password"
                  placeholder="sk_..."
                  value={formData.secretValue}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      secretValue: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleSaveSecret}>Save Secret</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {!siteId ? (
        <p role="status" className="text-sm text-muted-foreground">{t("settings.empty.noSite")}</p>
      ) : loadFailed ? (
        <Alert variant="destructive">
          <AlertDescription>{t("workspaceEmpty.secrets.error")}</AlertDescription>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => { void loadSecrets() }}>{t("common.retry")}</Button>
        </Alert>
      ) : !loading && secrets.length === 0 ? (
        <EmptyCard icon={<Key />} title={t("workspaceEmpty.secrets.title")}
          description={t("workspaceEmpty.secrets.description")} />
      ) : <SectionCard>
        {loading && <div role="status" aria-label="Loading secrets" className="sr-only">Loading secrets</div>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Provider</th>
                <th className="px-4 py-3 font-medium">Value</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <SettingsSecretsLoadingRows />
              ) : (
                secrets.map((secret) => (
                  <tr
                    key={secret.id}
                    className="hover:bg-muted/50 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium">{secret.name}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-secondary text-secondary-foreground border border-border">
                        {secret.provider}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {showValues[secret.id] && decryptedValues[secret.id]
                        ? decryptedValues[secret.id]
                        : "••••••••••••••••"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          onClick={() => toggleSecretVisibility(secret)}
                        >
                          {showValues[secret.id] ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            setSecretToDelete(secret);
                            setDeleteModalOpen(true);
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>}

      <ConfirmDialog
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        title="Delete Secret"
        description={
          <>
            Are you sure you want to delete the secret{" "}
            <span className="font-medium text-foreground">
              {secretToDelete?.name}
            </span>
            ? This action cannot be undone.
          </>
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (secretToDelete) {
            await handleDeleteSecret(secretToDelete);
          }
        }}
      />
    </div>
  );
}

"use client";

import type { ComposioDiscoveredToolDTO, ComposioExecuteToolResponse } from "@applyflow/shared";
import {
  Blocks,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Unplug,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useComposioGmailStatus,
  useComposioStatus,
  useConnectComposioGmail,
  useConnectComposioToolkit,
  useDisconnectComposioGmail,
  useExecuteComposioTool,
  useSearchComposioTools,
} from "@/hooks/use-composio";
import { ApiClientError } from "@/lib/api-client";

export function ComposioIntegrationsCard() {
  const statusQuery = useComposioStatus();
  const gmailStatusQuery = useComposioGmailStatus();
  const connectToolkit = useConnectComposioToolkit();
  const connectGmail = useConnectComposioGmail();
  const disconnectGmail = useDisconnectComposioGmail();
  const searchTools = useSearchComposioTools();
  const executeTool = useExecuteComposioTool();

  const [connectingSlug, setConnectingSlug] = useState<string | null>(null);
  const [customToolkitSlug, setCustomToolkitSlug] = useState("");
  const [searchQuery, setSearchQuery] = useState("get current authenticated user profile");
  const [discoveredTools, setDiscoveredTools] = useState<ComposioDiscoveredToolDTO[]>([]);
  const [selectedToolSlug, setSelectedToolSlug] = useState("");
  const [toolArgsJson, setToolArgsJson] = useState("{}");
  const [toolResult, setToolResult] = useState<ComposioExecuteToolResponse | null>(null);

  const handleConnect = async (slug: string) => {
    const clean = slug.trim().toLowerCase();
    if (!clean) return;
    setConnectingSlug(clean);
    try {
      const callbackUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/settings?composio=connected&toolkit=${encodeURIComponent(clean)}`
          : undefined;
      if (clean === "gmail") {
        const res = await connectGmail.mutateAsync({ callbackUrl });
        const targetUrl = res.authorizationUrl ?? res.redirectUrl;
        if (targetUrl) {
          window.location.href = targetUrl;
          return;
        }
      } else {
        const res = await connectToolkit.mutateAsync({
          toolkit: clean,
          callbackUrl,
        });
        if (res.redirectUrl) {
          window.location.href = res.redirectUrl;
          return;
        }
      }
      toast.success(`${clean} is already connected.`);
      void statusQuery.refetch();
      void gmailStatusQuery.refetch();
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : `Could not connect ${clean}.`,
      );
    } finally {
      setConnectingSlug(null);
    }
  };

  const handleSearchTools = async () => {
    if (!searchQuery.trim()) return;
    try {
      const connectedSlugs = (statusQuery.data?.toolkits ?? [])
        .filter((t) => t.connected)
        .map((t) => t.slug);
      const res = await searchTools.mutateAsync({
        query: searchQuery.trim(),
        ...(connectedSlugs.length > 0 ? { toolkits: connectedSlugs } : {}),
      });
      setDiscoveredTools(res.tools);
      if (res.tools[0] && !selectedToolSlug) {
        setSelectedToolSlug(res.tools[0].toolSlug);
      }
      if (res.tools.length === 0) {
        toast.info("No tools matched that query.");
      }
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : "Failed to search Composio tools.",
      );
    }
  };

  const handleExecuteTool = async () => {
    const slug = selectedToolSlug.trim();
    if (!slug) {
      toast.error("Select or enter a discovered tool slug first.");
      return;
    }
    let parsedArgs: Record<string, unknown> = {};
    if (toolArgsJson.trim()) {
      try {
        const val = JSON.parse(toolArgsJson) as unknown;
        if (typeof val !== "object" || val === null || Array.isArray(val)) {
          toast.error("Arguments must be a JSON object.");
          return;
        }
        parsedArgs = val as Record<string, unknown>;
      } catch {
        toast.error("Arguments must be valid JSON.");
        return;
      }
    }

    try {
      const res = await executeTool.mutateAsync({
        toolSlug: slug,
        arguments: parsedArgs,
      });
      setToolResult(res);
      toast.success(`Executed ${slug} cleanly.`);
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : `Failed to run ${slug}.`,
      );
    }
  };

  const configured = statusQuery.data?.configured ?? false;
  const toolkits = statusQuery.data?.toolkits ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Blocks className="h-4 w-4 text-primary" />
              Connected Workspace Integrations (Composio)
            </CardTitle>
            <CardDescription>
              Authorize developer &amp; productivity apps via Composio Connect Links and run tools
              under your Mitraa session.
            </CardDescription>
          </div>
          {statusQuery.data?.sessionId && (
            <Badge variant="outline" className="text-[10px] font-mono">
              Session active
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {statusQuery.isLoading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            Checking Composio integrations…
          </div>
        ) : !configured ? (
          <Alert>
            <AlertTitle>Composio not configured</AlertTitle>
            <AlertDescription className="text-xs">
              Add <code>COMPOSIO_API_KEY</code> on the API server to enable connected apps.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {toolkits.map((tk) => {
                const isGmail = tk.slug.toLowerCase() === "gmail";
                const gmailState = isGmail ? gmailStatusQuery.data : undefined;
                const isConnected = isGmail
                  ? Boolean(gmailState?.connected)
                  : tk.connected;
                const needsReconnect = isGmail && Boolean(gmailState?.needsReconnect);
                const gmailMisconfigured = isGmail && gmailState && !gmailState.authConfigValid;

                return (
                  <div
                    key={tk.slug}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-[#111114] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{tk.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {gmailMisconfigured
                          ? "Custom OAuth config needed"
                          : needsReconnect
                            ? "Reconnect required"
                            : isConnected
                              ? gmailState?.connectedEmail || "Connected"
                              : tk.isNoAuth
                                ? "No auth required"
                                : "Not connected"}
                      </p>
                    </div>
                    {isConnected && !needsReconnect ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" />
                          Active
                        </Badge>
                        {isGmail && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-muted-foreground"
                            disabled={disconnectGmail.isPending}
                            onClick={() =>
                              disconnectGmail.mutate(undefined, {
                                onSuccess: () => toast.success("Composio Gmail disconnected."),
                                onError: (err) =>
                                  toast.error(
                                    err instanceof ApiClientError
                                      ? err.message
                                      : "Could not disconnect Gmail.",
                                  ),
                              })
                            }
                            title="Disconnect Gmail"
                          >
                            <Unplug className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 text-xs"
                        disabled={connectingSlug === tk.slug || Boolean(gmailMisconfigured)}
                        onClick={() => void handleConnect(tk.slug)}
                      >
                        {connectingSlug === tk.slug ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : needsReconnect ? (
                          <RefreshCw className="h-3 w-3" />
                        ) : (
                          <ExternalLink className="h-3 w-3" />
                        )}
                        {needsReconnect ? "Reconnect" : "Connect"}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[200px] space-y-1">
                <Label htmlFor="composio-custom-slug" className="text-xs">
                  Connect another toolkit slug
                </Label>
                <Input
                  id="composio-custom-slug"
                  value={customToolkitSlug}
                  onChange={(e) => setCustomToolkitSlug(e.target.value)}
                  placeholder="e.g., googledrive, airtable, jira"
                  className="h-8 text-xs"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                disabled={!customToolkitSlug.trim() || Boolean(connectingSlug)}
                onClick={() => void handleConnect(customToolkitSlug)}
              >
                Connect Toolkit
              </Button>
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium text-zinc-200">
                Discover &amp; Run a Real Tool Call
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Describe the tool action (e.g., list my github repositories)"
                  className="flex-1 min-w-[220px] h-8 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  disabled={searchTools.isPending}
                  onClick={() => void handleSearchTools()}
                >
                  {searchTools.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  Search Tools
                </Button>
              </div>

              {discoveredTools.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {discoveredTools.slice(0, 8).map((tool) => (
                    <button
                      key={tool.toolSlug}
                      type="button"
                      onClick={() => setSelectedToolSlug(tool.toolSlug)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-mono transition-colors cursor-pointer ${
                        selectedToolSlug === tool.toolSlug
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-[#111114] text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {tool.toolSlug}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="composio-tool-slug" className="text-xs">
                    Tool slug
                  </Label>
                  <Input
                    id="composio-tool-slug"
                    value={selectedToolSlug}
                    onChange={(e) => setSelectedToolSlug(e.target.value)}
                    placeholder="Select a discovered tool slug"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="composio-tool-args" className="text-xs">
                    Arguments (JSON)
                  </Label>
                  <Textarea
                    id="composio-tool-args"
                    rows={2}
                    value={toolArgsJson}
                    onChange={(e) => setToolArgsJson(e.target.value)}
                    className="text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={executeTool.isPending || !selectedToolSlug.trim()}
                  onClick={() => void handleExecuteTool()}
                >
                  {executeTool.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Run Tool
                </Button>
              </div>

              {toolResult && (
                <div className="rounded-lg border border-border bg-[#0c0c0f] p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-emerald-300">{toolResult.toolSlug}</span>
                    <span className="text-[11px] text-muted-foreground font-mono">
                      status={toolResult.resultType} · logId={toolResult.logId || "none"}
                    </span>
                  </div>
                  <pre className="max-h-48 overflow-auto text-[11px] text-zinc-300">
                    {JSON.stringify(toolResult.data, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

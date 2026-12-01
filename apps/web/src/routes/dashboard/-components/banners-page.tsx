import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ALLOWED_BANNER_MIME_TYPES,
  MAX_BANNER_NAME_LENGTH,
} from "@tepirek-revamped/api/protocol/banner/http-api-contract";
import {
  Check,
  Code2,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Shield,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { QueryErrorState } from "@/components/ui/query-error-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Banner, BannerList } from "@/features/banners/banner-api";
import {
  allBannersQueryOptions,
  deleteBannerMutationOptions,
  getBannerUploadErrorMessage,
  ownBannersQueryOptions,
  uploadBannerMutationOptions,
} from "@/features/banners/banner-queries";
import {
  buildBannerPublicUrl,
  buildMargonemBbCode,
  deriveDefaultBannerName,
  formatBannerSize,
  validateBannerFile,
} from "@/features/banners/banner-url";
import { getErrorMessage } from "@/lib/errors";
import { appEffectQuery } from "@/lib/http-api-client-runtime";
import { isAdmin } from "@/lib/route-helpers";
import { cn, formatDateTime } from "@/lib/utils";
import type { AuthSession } from "@/types/route";

interface BannersPageProps {
  readonly session: AuthSession;
}

type BannerTab = "all" | "own";

type CopyKind = "bbcode" | "url";

const ACCEPTED_MIME_STRING = ALLOWED_BANNER_MIME_TYPES.join(",");

const copyToClipboard = async (text: string, successLabel: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(successLabel);

    return true;
  } catch {
    toast.error("Nie udało się skopiować do schowka.");

    return false;
  }
};

const BannersPage = ({ session }: BannersPageProps) => {
  const isAdminUser = isAdmin(session);
  const ownBannersQuery = useQuery(ownBannersQueryOptions());
  const allBannersQuery = useQuery({
    ...allBannersQueryOptions(),
    enabled: isAdminUser,
  });

  if (ownBannersQuery.isPending) {
    return <LoadingSpinner />;
  }

  if (ownBannersQuery.isError && ownBannersQuery.data === undefined) {
    return (
      <QueryErrorState
        message={getErrorMessage(
          ownBannersQuery.error,
          "Nie udało się wczytać banerów. Spróbuj ponownie."
        )}
        onRetry={() => {
          void ownBannersQuery.refetch();
        }}
      />
    );
  }

  return (
    // oxlint-disable-next-line no-use-before-define -- the page boundary keeps query lifecycle separate from content UI
    <BannersContent
      allBannersData={allBannersQuery.data}
      allBannersError={
        allBannersQuery.isError ? allBannersQuery.error : undefined
      }
      isAdminUser={isAdminUser}
      isAllBannersLoading={allBannersQuery.isPending}
      isRefreshing={ownBannersQuery.isFetching}
      onRetryAll={() => {
        void allBannersQuery.refetch();
      }}
      onRetryOwn={() => {
        void ownBannersQuery.refetch();
      }}
      ownBannersData={ownBannersQuery.data}
      ownRefreshError={
        ownBannersQuery.isError ? ownBannersQuery.error : undefined
      }
    />
  );
};

export default BannersPage;

interface BannerUploadCardProps {
  readonly isAtLimit: boolean;
  readonly isUploading: boolean;
  readonly limit: number;
  readonly onUpload: (input: {
    readonly data: Uint8Array;
    readonly name: string;
  }) => Promise<boolean>;
  readonly ownCount: number;
}

const BannerUploadCard = ({
  isAtLimit,
  isUploading,
  limit,
  onUpload,
  ownCount,
}: BannerUploadCardProps) => {
  const fileInputId = useId();
  const nameInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [bannerName, setBannerName] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const previewUrl = useMemo(
    () => (selectedFile === null ? null : URL.createObjectURL(selectedFile)),
    [selectedFile]
  );

  useEffect(() => {
    if (previewUrl === null) {
      return;
    }

    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearSelection = () => {
    setSelectedFile(null);
    setBannerName("");
    setLocalError(null);

    if (fileInputRef.current !== null) {
      fileInputRef.current.value = "";
    }
  };

  const handleSelectedFile = (file: File | undefined) => {
    if (file === undefined) {
      return;
    }

    const validationError = validateBannerFile(file);

    if (validationError !== null) {
      setLocalError(validationError);
      setSelectedFile(null);

      if (fileInputRef.current !== null) {
        fileInputRef.current.value = "";
      }

      return;
    }

    setLocalError(null);
    setSelectedFile(file);
    setBannerName((current) =>
      current.trim().length > 0 ? current : deriveDefaultBannerName(file.name)
    );
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleSelectedFile(event.target.files?.[0]);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();

    if (!isAtLimit && !isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);

    if (isAtLimit || isUploading) {
      return;
    }

    handleSelectedFile(event.dataTransfer.files[0]);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (selectedFile === null) {
      setLocalError("Wybierz plik obrazu do wgrania.");

      return;
    }

    const trimmedName = bannerName.trim();

    if (
      trimmedName.length === 0 ||
      trimmedName.length > MAX_BANNER_NAME_LENGTH
    ) {
      setLocalError(
        `Nazwa banera musi mieć od 1 do ${MAX_BANNER_NAME_LENGTH} znaków.`
      );

      return;
    }

    setLocalError(null);

    try {
      const arrayBuffer = await selectedFile.arrayBuffer();
      const uploaded = await onUpload({
        data: new Uint8Array(arrayBuffer),
        name: trimmedName,
      });

      if (uploaded) {
        clearSelection();
      }
    } catch {
      setLocalError("Nie udało się odczytać wybranego pliku.");
    }
  };

  return (
    <section
      aria-labelledby="banner-upload-heading"
      className="border-border bg-card rounded-xl border p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            className="flex items-center gap-2 text-base font-semibold"
            id="banner-upload-heading"
          >
            <Upload aria-hidden="true" className="size-4" />
            Wgraj nowy baner
          </h2>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Obsługiwane formaty: PNG, JPG, WebP oraz animowane GIF (maks. 5 MB).
          </p>
        </div>
        <Badge variant={isAtLimit ? "destructive" : "secondary"}>
          {ownCount} / {limit} banerów
        </Badge>
      </div>

      {isAtLimit && (
        <div
          className="border-destructive/30 bg-destructive/5 text-destructive mb-4 rounded-lg border px-3 py-2 text-sm"
          role="alert"
        >
          Osiągnąłeś limit {limit} banerów. Usuń jeden z istniejących, aby wgrać
          kolejny.
        </div>
      )}

      <form
        className="space-y-4"
        // oxlint-disable-next-line @typescript-eslint/no-misused-promises
        onSubmit={handleSubmit}
      >
        <div
          className={cn(
            "border-border bg-muted/30 relative rounded-xl border-2 border-dashed p-6 transition-colors",
            isDragging && "border-primary bg-primary/5",
            (isAtLimit || isUploading) && "opacity-60"
          )}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <input
            accept={ACCEPTED_MIME_STRING}
            className="sr-only"
            disabled={isAtLimit || isUploading}
            id={fileInputId}
            onChange={handleFileChange}
            ref={fileInputRef}
            type="file"
          />

          {selectedFile === null ? (
            <label
              className={cn(
                "flex flex-col items-center justify-center gap-2 text-center",
                isAtLimit || isUploading
                  ? "cursor-not-allowed"
                  : "cursor-pointer"
              )}
              htmlFor={fileInputId}
            >
              <div className="bg-muted text-muted-foreground flex size-11 items-center justify-center rounded-lg">
                <ImageIcon aria-hidden="true" className="size-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium">
                  Kliknij, aby wybrać obraz lub upuść plik tutaj
                </p>
                <p className="text-muted-foreground text-xs">
                  PNG, JPG, WebP, GIF · do 5 MB
                </p>
              </div>
            </label>
          ) : (
            <div className="space-y-3">
              {previewUrl !== null && (
                <div className="bg-background/80 border-border flex max-h-56 items-center justify-center overflow-hidden rounded-lg border p-3">
                  <img
                    alt={`Podgląd pliku ${selectedFile.name}`}
                    className="max-h-48 max-w-full rounded object-contain"
                    src={previewUrl}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-muted-foreground min-w-0">
                  <span className="text-foreground font-medium break-all">
                    {selectedFile.name}
                  </span>{" "}
                  · {formatBannerSize(selectedFile.size)}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    disabled={isUploading}
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Zmień plik
                  </Button>
                  <Button
                    aria-label="Usuń wybrany plik"
                    disabled={isUploading}
                    onClick={clearSelection}
                    size="icon"
                    type="button"
                    variant="ghost"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor={nameInputId}>Nazwa banera</Label>
            <Input
              disabled={isAtLimit || isUploading}
              id={nameInputId}
              maxLength={MAX_BANNER_NAME_LENGTH}
              onChange={(event) => {
                setBannerName(event.target.value);
              }}
              placeholder="np. Baner klanowy na profil"
              required
              value={bannerName}
            />
          </div>
          <Button
            disabled={
              isAtLimit ||
              isUploading ||
              selectedFile === null ||
              bannerName.trim().length === 0
            }
            type="submit"
          >
            {isUploading ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Wgrywanie…
              </>
            ) : (
              <>
                <Upload aria-hidden="true" className="size-4" />
                Wgraj baner
              </>
            )}
          </Button>
        </div>

        {localError !== null && (
          <p className="text-destructive text-sm" role="alert">
            {localError}
          </p>
        )}
      </form>
    </section>
  );
};

interface BannerCardProps {
  readonly banner: Banner;
  readonly onRequestDelete: (banner: Banner) => void;
  readonly showAuthor: boolean;
}

const BannerCard = ({
  banner,
  onRequestDelete,
  showAuthor,
}: BannerCardProps) => {
  const [copiedKind, setCopiedKind] = useState<CopyKind | null>(null);
  const publicUrl = buildBannerPublicUrl(banner.publicPath);
  const bbCode = buildMargonemBbCode(publicUrl);

  const handleCopy = async (kind: CopyKind) => {
    const copied =
      kind === "bbcode"
        ? await copyToClipboard(bbCode, "Skopiowano kod BBCode")
        : await copyToClipboard(publicUrl, "Skopiowano link do banera");

    if (copied) {
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((current) => (current === kind ? null : current));
      }, 2000);
    }
  };

  return (
    <article className="border-border bg-card flex flex-col overflow-hidden rounded-xl border">
      <div className="bg-muted/40 border-border flex min-h-36 items-center justify-center border-b p-4">
        <img
          alt={banner.name}
          className="max-h-44 max-w-full rounded object-contain"
          loading="lazy"
          src={publicUrl}
        />
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h3 className="truncate text-sm font-semibold">{banner.name}</h3>
            <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
              <Badge className="uppercase" variant="secondary">
                {banner.extension}
              </Badge>
              {banner.width !== null && banner.height !== null && (
                <span>
                  {banner.width} × {banner.height} px
                </span>
              )}
              <span>· {formatBannerSize(banner.sizeBytes)}</span>
              <span>· {formatDateTime(banner.createdAt)}</span>
            </div>
          </div>
          <Button
            aria-label={`Usuń baner ${banner.name}`}
            className="text-muted-foreground hover:text-destructive shrink-0"
            onClick={() => {
              onRequestDelete(banner);
            }}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
        </div>

        {showAuthor && (
          <div className="text-muted-foreground flex items-center gap-2 text-xs">
            <Avatar className="size-5">
              <AvatarImage
                alt={banner.user?.name ?? "Autor"}
                src={banner.user?.image ?? undefined}
              />
              <AvatarFallback className="text-[10px]">
                {(banner.user?.name ?? "?").slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="truncate">
              Dodane przez{" "}
              <span className="text-foreground font-medium">
                {banner.user?.name ?? "Nieznany gracz"}
              </span>
            </span>
          </div>
        )}

        <div className="bg-muted/60 border-border rounded-lg border px-2.5 py-2">
          <p className="text-muted-foreground font-mono text-[11px] break-all select-all">
            {bbCode}
          </p>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button
            className="flex-1"
            // oxlint-disable-next-line @typescript-eslint/no-misused-promises
            onClick={async () => {
              await handleCopy("bbcode");
            }}
            size="sm"
            type="button"
          >
            {copiedKind === "bbcode" ? (
              <Check aria-hidden="true" className="size-3.5" />
            ) : (
              <Code2 aria-hidden="true" className="size-3.5" />
            )}
            Kopiuj BBCode
          </Button>
          <Button
            className="flex-1"
            // oxlint-disable-next-line @typescript-eslint/no-misused-promises
            onClick={async () => {
              await handleCopy("url");
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {copiedKind === "url" ? (
              <Check aria-hidden="true" className="size-3.5" />
            ) : (
              <Link2 aria-hidden="true" className="size-3.5" />
            )}
            Kopiuj link
          </Button>
          <Button
            aria-label={`Otwórz baner ${banner.name} w nowej karcie`}
            nativeButton={false}
            render={
              <a href={publicUrl} rel="noreferrer" target="_blank">
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            }
            size="icon-sm"
            variant="outline"
          />
        </div>
      </div>
    </article>
  );
};

const BannerGrid = ({
  banners,
  emptyMessage,
  onRequestDelete,
  showAuthor,
}: {
  readonly banners: readonly Banner[];
  readonly emptyMessage: string;
  readonly onRequestDelete: (banner: Banner) => void;
  readonly showAuthor: boolean;
}) => {
  if (banners.length === 0) {
    return (
      <EmptyState
        icon={<ImageIcon aria-hidden="true" />}
        message={emptyMessage}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {banners.map((banner) => (
        <BannerCard
          banner={banner}
          key={banner.id}
          onRequestDelete={onRequestDelete}
          showAuthor={showAuthor}
        />
      ))}
    </div>
  );
};

interface BannersContentProps {
  readonly allBannersData: BannerList | undefined;
  readonly allBannersError: unknown;
  readonly isAdminUser: boolean;
  readonly isAllBannersLoading: boolean;
  readonly isRefreshing: boolean;
  readonly onRetryAll: () => void;
  readonly onRetryOwn: () => void;
  readonly ownBannersData: BannerList;
  readonly ownRefreshError: unknown;
}

const BannersContent = ({
  allBannersData,
  allBannersError,
  isAdminUser,
  isAllBannersLoading,
  isRefreshing,
  onRetryAll,
  onRetryOwn,
  ownBannersData,
  ownRefreshError,
}: BannersContentProps) => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<BannerTab>("own");
  const [bannerToDelete, setBannerToDelete] = useState<Banner | null>(null);

  const uploadMutation = useMutation(
    uploadBannerMutationOptions(queryClient, appEffectQuery, {
      onError: (error) => {
        toast.error(getBannerUploadErrorMessage(error));
      },
      onRefreshError: () => {
        toast.error("Baner został wgrany, ale nie udało się odświeżyć listy.");
      },
    })
  );

  const deleteMutation = useMutation(
    deleteBannerMutationOptions(queryClient, appEffectQuery, {
      onError: (error) => {
        toast.error(
          getErrorMessage(
            error,
            "Nie udało się usunąć banera. Spróbuj ponownie."
          )
        );
      },
      onRefreshError: () => {
        toast.error("Nie udało się odświeżyć listy banerów.");
      },
    })
  );

  const handleUpload = async (input: {
    readonly data: Uint8Array;
    readonly name: string;
  }) => {
    try {
      await uploadMutation.mutateAsync(input);
      toast.success("Baner został wgrany");

      return true;
    } catch {
      return false;
    }
  };

  const isAtLimit = ownBannersData.ownCount >= ownBannersData.limit;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div>
        <h1 className="text-foreground font-serif text-2xl font-bold tracking-tight">
          Banery profilowe
        </h1>
        <p className="text-muted-foreground text-sm">
          Wgrywaj obrazki i animowane GIF-y hostowane bezpośrednio u nas —
          gotowe do wklejenia w opisie profilu w Margonem jako BBCode{" "}
          <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
            [img]...[/img]
          </code>
          .
        </p>
      </div>

      {isRefreshing && (
        <p
          aria-live="polite"
          className="text-muted-foreground text-center text-xs"
        >
          Odświeżanie…
        </p>
      )}

      {ownRefreshError !== undefined && (
        <div
          aria-live="assertive"
          className="border-destructive/30 bg-destructive/5 flex items-center justify-between gap-3 rounded-xl border p-3"
          role="alert"
        >
          <p className="text-destructive text-sm">
            {getErrorMessage(
              ownRefreshError,
              "Nie udało się odświeżyć listy banerów."
            )}
          </p>
          <Button onClick={onRetryOwn} size="sm" variant="outline">
            Spróbuj ponownie
          </Button>
        </div>
      )}

      <BannerUploadCard
        isAtLimit={isAtLimit}
        isUploading={uploadMutation.isPending}
        limit={ownBannersData.limit}
        onUpload={handleUpload}
        ownCount={ownBannersData.ownCount}
      />

      {isAdminUser ? (
        <Tabs
          className="gap-4"
          onValueChange={(value: unknown) => {
            if (value === "own" || value === "all") {
              setActiveTab(value);
            }
          }}
          value={activeTab}
        >
          <div className="border-border border-b pb-2">
            <TabsList
              aria-label="Zakładki banerów profilowych"
              className="gap-1"
              variant="line"
            >
              <TabsTrigger className="flex-none px-3" value="own">
                Moje banery
                <span className="text-muted-foreground font-mono text-xs">
                  {ownBannersData.items.length}
                </span>
              </TabsTrigger>
              <TabsTrigger className="flex-none px-3" value="all">
                <Shield aria-hidden="true" className="size-3.5" />
                Wszystkie w gildii
                {allBannersData !== undefined && (
                  <span className="text-muted-foreground font-mono text-xs">
                    {allBannersData.items.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="own">
            <BannerGrid
              banners={ownBannersData.items}
              emptyMessage="Nie masz jeszcze żadnych banerów. Wgraj pierwszy obrazek powyżej."
              onRequestDelete={setBannerToDelete}
              showAuthor={false}
            />
          </TabsContent>

          <TabsContent value="all">
            {isAllBannersLoading && allBannersData === undefined && (
              <LoadingSpinner />
            )}
            {allBannersError !== undefined && allBannersData === undefined && (
              <QueryErrorState
                message={getErrorMessage(
                  allBannersError,
                  "Nie udało się wczytać wszystkich banerów."
                )}
                onRetry={onRetryAll}
              />
            )}
            {allBannersData !== undefined && (
              <BannerGrid
                banners={allBannersData.items}
                emptyMessage="Nikt w gildii nie wgrał jeszcze żadnego banera."
                onRequestDelete={setBannerToDelete}
                showAuthor
              />
            )}
          </TabsContent>
        </Tabs>
      ) : (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Twoje banery</h2>
            <span className="text-muted-foreground text-sm">
              {ownBannersData.items.length} z {ownBannersData.limit}
            </span>
          </div>
          <BannerGrid
            banners={ownBannersData.items}
            emptyMessage="Nie masz jeszcze żadnych banerów. Wgraj pierwszy obrazek powyżej."
            onRequestDelete={setBannerToDelete}
            showAuthor={false}
          />
        </section>
      )}

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setBannerToDelete(null);
          }
        }}
        open={bannerToDelete !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Czy na pewno chcesz usunąć baner?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Baner &quot;{bannerToDelete?.name}&quot; zostanie trwale usunięty
              i przestanie wyświetlać się na profilach w Margonem, które używają
              jego linku.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Anuluj
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (bannerToDelete !== null) {
                  deleteMutation.mutate(
                    { id: bannerToDelete.id },
                    {
                      onSuccess: () => {
                        toast.success("Baner został usunięty");
                        setBannerToDelete(null);
                      },
                    }
                  );
                }
              }}
            >
              {deleteMutation.isPending ? "Usuwanie…" : "Usuń"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

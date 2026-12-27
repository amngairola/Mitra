"use client";

import { FileText, ImageUp, X } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface FileDropzoneProps {
  accept: string;
  label: string;
  helperText: string;
  selectedFileName?: string | null;
  previewUrl?: string | null;
  onFileSelected: (file: File | null) => void;
  className?: string;
}

export function FileDropzone({
  accept,
  label,
  helperText,
  selectedFileName,
  previewUrl,
  onFileSelected,
  className,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    onFileSelected(file);
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    handleFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    handleFile(event.dataTransfer.files?.[0]);
  };

  const isImage = accept.includes("image");

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={onDrop}
      className={cn(
        "relative flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-[#101013] px-5 py-6 text-center transition-colors",
        isDragging && "border-primary bg-primary/5",
        className,
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={onChange}
        className="sr-only"
      />

      {selectedFileName ? (
        <div className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-left">
          <div className="flex min-w-0 items-center gap-3">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={selectedFileName}
                className="h-10 w-10 rounded-md border border-border object-cover shrink-0"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
                <FileText className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{selectedFileName}</p>
              <p className="text-xs text-muted-foreground">Ready for review</p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              if (inputRef.current) inputRef.current.value = "";
              onFileSelected(null);
            }}
            aria-label="Remove selected file"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
            {isImage ? <ImageUp className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
          </div>
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="mt-1 text-xs text-muted-foreground">{helperText}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => inputRef.current?.click()}
          >
            Browse file
          </Button>
        </>
      )}
    </div>
  );
}

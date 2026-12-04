"use client"

import { FileUp, PenLine } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { SourceUploader } from "@/components/admin/source-uploader"
import { Button, buttonVariants } from "@/components/ui/button"
import type { UploadSourceType } from "@/lib/sources"

/**
 * A category's add actions: "Upload document" (primary; opens the upload modal) and
 * "Write text" (secondary; the create-text-source page). Both create a document in the
 * same category, which then takes the category's knowledge area access.
 */
export function AddSourceButton({ collectionId, collectionType, size = "lg" }: { collectionId: string | null; collectionType: UploadSourceType | null; size?: "lg" | "default" }) {
  const [uploading, setUploading] = useState(false)

  return (
    <>
      <Link href={`/admin/knowledge/new${collectionId ? `?collection=${collectionId}` : ""}`} className={buttonVariants({ variant: "outline", size })}>
        <PenLine aria-hidden="true" />
        Write text
      </Link>
      <Button size={size} onClick={() => setUploading(true)}>
        <FileUp aria-hidden="true" />
        Upload document
      </Button>
      <SourceUploader collectionId={collectionId} collectionType={collectionType} open={uploading} onOpenChange={setUploading} />
    </>
  )
}

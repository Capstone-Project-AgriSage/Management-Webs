import { packagingDescription, type DisplayPackaging } from '@/utils/packagingHierarchy'

export default function PackagingDescription({ packaging, baseUnit, className = '' }: {
  packaging?: DisplayPackaging | null; baseUnit: string; className?: string
}) {
  const description = packagingDescription(packaging, baseUnit)
  return description ? <p className={`mt-1 max-w-80 text-xs font-normal leading-relaxed text-on-surface-variant ${className}`}>Quy cách: {description}</p> : null
}

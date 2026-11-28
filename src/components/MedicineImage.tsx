import { Pill } from 'lucide-react';
import { useState } from 'react';

export function MedicineImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#F3F8F9] via-[#EBF5F6] to-white flex flex-col items-center justify-center p-4 text-center">
        <Pill className="w-8 h-8 text-[#0F6E6E] mb-2" />
        <span className="text-xs font-medium text-[#02475B] line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

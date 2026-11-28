import type { ReactNode } from "react";
import {
  CameraIcon,
  FurnitureIcon,
  LaptopIcon,
  MotorcycleIcon,
  PhoneDeviceIcon,
  TagIcon,
} from "./icons";

type CategoryMeta = { label: string; icon: (size: number) => ReactNode };

const META: Record<string, CategoryMeta> = {
  bike: { label: "Bike", icon: (s) => <MotorcycleIcon size={s} /> },
  phone: { label: "Phone", icon: (s) => <PhoneDeviceIcon size={s} /> },
  laptop: { label: "Laptop", icon: (s) => <LaptopIcon size={s} /> },
  camera: { label: "Camera", icon: (s) => <CameraIcon size={s} /> },
  furniture: { label: "Furniture", icon: (s) => <FurnitureIcon size={s} /> },
};

export function categoryMeta(category: string): CategoryMeta {
  return (
    META[category] ?? {
      label: capitalize(category),
      icon: (s) => <TagIcon size={s} />,
    }
  );
}

export const capitalize = (s: string) =>
  s.length ? s[0]!.toUpperCase() + s.slice(1) : s;

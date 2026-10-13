export interface Service {
  id: string
  label: string
  durationMin: number
  description: string
  priceFrom?: number
  gender: 'male' | 'female' | 'unisex'
  category: string
  icon: string
}

export interface ServiceCategory {
  id: string
  label: string
  gender: 'male' | 'female' | 'unisex'
  icon: string
}

// ─── Categories ──────────────────────────────────────────────────────────────

export const CATEGORIES: ServiceCategory[] = [
  // Male
  { id: 'cuts', label: 'Haircut', gender: 'male', icon: 'cut' },
  { id: 'beard', label: 'Beard', gender: 'male', icon: 'man' },
  { id: 'grooming', label: 'Grooming', gender: 'male', icon: 'sparkles' },

  // Female
  { id: 'hair', label: 'Hair', gender: 'female', icon: 'color-wand' },
  { id: 'nails', label: 'Nails', gender: 'female', icon: 'hand-left' },
  { id: 'makeup', label: 'Makeup', gender: 'female', icon: 'rose' },
  { id: 'spa', label: 'Spa', gender: 'female', icon: 'leaf' },
  { id: 'skincare', label: 'Skincare', gender: 'female', icon: 'water' },

  // Unisex
  { id: 'color', label: 'Color', gender: 'unisex', icon: 'color-palette' },
  { id: 'treatment', label: 'Hair Treatment', gender: 'unisex', icon: 'medical' },
]

// ─── Services ─────────────────────────────────────────────────────────────────

export const ALL_SERVICES: Service[] = [
  // ── Male services ─────────────────────────────────────────────
  {
    id: 'haircut',
    label: 'Haircut',
    durationMin: 40,
    description: 'Classic cut tailored to your style',
    priceFrom: 200,
    gender: 'male',
    category: 'cuts',
    icon: 'cut',
  },
  {
    id: 'beard-trim',
    label: 'Beard',
    durationMin: 25,
    description: 'Shape and clean up your beard',
    priceFrom: 150,
    gender: 'male',
    category: 'beard',
    icon: 'man',
  },
  {
    id: 'lineup',
    label: 'Lineup',
    durationMin: 20,
    description: 'Sharp edge-up around hairline',
    priceFrom: 100,
    gender: 'male',
    category: 'grooming',
    icon: 'sparkles',
  },
  {
    id: 'face-cleansing',
    label: 'Face Cleansing',
    durationMin: 30,
    description: 'Deep cleanse and refresh for men',
    priceFrom: 200,
    gender: 'male',
    category: 'grooming',
    icon: 'water',
  },

  // ── Female services ───────────────────────────────────────────
  {
    id: 'blowout',
    label: 'Blowout',
    durationMin: 45,
    description: 'Professional blow-dry and style',
    priceFrom: 300,
    gender: 'female',
    category: 'hair',
    icon: 'color-wand',
  },
  {
    id: 'hair-cut-female',
    label: 'Haircut & Style',
    durationMin: 60,
    description: 'Cut and finish with a professional stylist',
    priceFrom: 400,
    gender: 'female',
    category: 'hair',
    icon: 'color-wand',
  },
  {
    id: 'keratin',
    label: 'Keratin Treatment',
    durationMin: 120,
    description: 'Smooth and strengthen your hair',
    priceFrom: 1200,
    gender: 'female',
    category: 'hair',
    icon: 'color-wand',
  },
  {
    id: 'manicure',
    label: 'Manicure',
    durationMin: 45,
    description: 'Classic nail care and polish',
    priceFrom: 250,
    gender: 'female',
    category: 'nails',
    icon: 'hand-left',
  },
  {
    id: 'gel-nails',
    label: 'Gel Nails',
    durationMin: 60,
    description: 'Long-lasting gel polish application',
    priceFrom: 350,
    gender: 'female',
    category: 'nails',
    icon: 'hand-left',
  },
  {
    id: 'pedicure',
    label: 'Pedicure',
    durationMin: 50,
    description: 'Complete foot care and polish',
    priceFrom: 300,
    gender: 'female',
    category: 'nails',
    icon: 'hand-left',
  },
  {
    id: 'full-makeup',
    label: 'Full Makeup',
    durationMin: 60,
    description: 'Complete makeup application for any occasion',
    priceFrom: 800,
    gender: 'female',
    category: 'makeup',
    icon: 'rose',
  },
  {
    id: 'facial',
    label: 'Facial',
    durationMin: 60,
    description: 'Deep cleansing and rejuvenating facial',
    priceFrom: 600,
    gender: 'female',
    category: 'skincare',
    icon: 'water',
  },
  {
    id: 'massage',
    label: 'Relaxing Massage',
    durationMin: 60,
    description: 'Full body relaxation massage',
    priceFrom: 700,
    gender: 'female',
    category: 'spa',
    icon: 'leaf',
  },

  // ── Unisex ────────────────────────────────────────────────────
  {
    id: 'hair-color',
    label: 'Hair Coloring',
    durationMin: 90,
    description: 'Full color change or highlights',
    priceFrom: 600,
    gender: 'unisex',
    category: 'color',
    icon: 'color-palette',
  },
  {
    id: 'hair-treatment',
    label: 'Hair Treatment',
    durationMin: 45,
    description: 'Deep conditioning and repair',
    priceFrom: 350,
    gender: 'unisex',
    category: 'treatment',
    icon: 'medical',
  },
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getServicesForGender(gender: 'male' | 'female'): Service[] {
  return ALL_SERVICES.filter((s) => s.gender === gender || s.gender === 'unisex')
}

export function getCategoriesForGender(gender: 'male' | 'female'): ServiceCategory[] {
  return CATEGORIES.filter((c) => c.gender === gender || c.gender === 'unisex')
}

export function getServiceById(id: string): Service | undefined {
  return ALL_SERVICES.find((s) => s.id === id)
}

export function getServicesByCategory(categoryId: string, gender: 'male' | 'female'): Service[] {
  return getServicesForGender(gender).filter((s) => s.category === categoryId)
}

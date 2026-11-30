import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { getSiteSettings } from '@/lib/settings';
import { withSiteName } from '@/lib/seo-program';
import { absoluteUrl, getSeoSettings, robotsFor } from '@/lib/seo';
import { JsonLd, breadcrumbJsonLd } from '@/lib/structured-data';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { PLACEHOLDER_IMAGE } from '@/lib/images';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [category, seo, settings] = await Promise.all([
    prisma.category.findUnique({ where: { slug } }),
    getSeoSettings(),
    getSiteSettings(),
  ]);
  if (!category || !category.isActive) {
    return { title: 'Catégorie introuvable', robots: { index: false, follow: true } };
  }

  const url = absoluteUrl(`/categories/${category.slug}`);
  const title = withSiteName(category.seoTitle || category.name, settings.siteName, 80);
  const description = category.seoDescription || category.description;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      locale: 'fr_FR',
      siteName: settings.siteName,
      url,
      title,
      description,
    },
    robots: robotsFor(seo.allowIndexing),
  };
}

function firstProductImage(images: string): string {
  try {
    const parsed: unknown = JSON.parse(images);
    if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0]) return parsed[0];
  } catch {
    // champ image absent ou invalide : on retombe sur le visuel générique
  }
  return PLACEHOLDER_IMAGE;
}

export default async function CategoryLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [category, settings] = await Promise.all([
    prisma.category.findUnique({
      where: { slug },
      include: { products: { where: { isActive: true }, orderBy: { name: 'asc' } } },
    }),
    getSiteSettings(),
  ]);
  if (!category || !category.isActive) notFound();

  const items = category.products.map((product, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: product.name,
    url: absoluteUrl(`/produit/${product.slug}`),
  }));

  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: 'Accueil', path: '/' },
            { name: 'Catégories', path: '/categories' },
            { name: category.name, path: `/categories/${category.slug}` },
          ]),
          { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: items },
        ]}
      />
      <Navbar siteName={settings.siteName} phone={settings.companyPhone} slogan={settings.slogan} />

      <main className="flex-1 bg-ivory py-10 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8">
        <nav className="text-[11px] text-secondaryText" aria-label="Fil d’Ariane">
          <Link href="/">Accueil</Link> › <Link href="/categories">Catégories</Link> › {category.name}
        </nav>

        <div className="space-y-3 max-w-3xl">
          <h1 className="font-poppins font-semibold text-3xl text-primaryText tracking-tight">
            {category.name}
          </h1>
          <p className="text-sm text-secondaryText leading-relaxed whitespace-pre-line">
            {category.content || category.description}
          </p>
          <Link
            href={`/boutique?categorie=${category.slug}`}
            className="inline-flex items-center text-xs font-medium text-forest hover:text-forest-dark underline"
          >
            Voir toute la sélection et commander
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {category.products.map((product) => (
            <Link
              key={product.id}
              href={`/produit/${product.slug}`}
              className="bg-white rounded-xl border border-subtleBorder p-4 space-y-2 hover:border-forest/80 transition-colors"
            >
              <div className="relative h-40 w-full overflow-hidden rounded-lg bg-ivory">
                <Image
                  src={firstProductImage(product.images)}
                  alt={product.name}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  className="object-cover"
                />
              </div>
              <h2 className="text-sm font-semibold text-primaryText">{product.name}</h2>
              <p className="text-xs text-secondaryText">{product.shortDescription}</p>
            </Link>
          ))}
        </div>

        <div className="flex flex-wrap gap-4 text-sm text-forest underline">
          <Link href="/calculateurs/quantite">Calculer ma quantité de bois</Link>
          <Link href="/guides/essences">Choisir mon essence de bois</Link>
        </div>
      </main>

      <Footer settings={settings} />
    </>
  );
}

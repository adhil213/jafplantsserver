import { Router } from 'express'
import { parseCatalogueQuery } from '../validation/catalogueQuery.js'
import {
  buildCatalogue,
  getCatalogueFacets,
  getProductDetail,
} from '../services/catalogue.js'
import { getFeaturedProducts } from '../services/homeFeatured.js'
import { buildSitemapXml } from '../services/sitemap.js'

export const catalogueRouter = Router()

catalogueRouter.get('/products', async (req, res) => {
  try {
    const query = parseCatalogueQuery(req.query)
    const [result, facets] = await Promise.all([
      buildCatalogue(query),
      getCatalogueFacets(),
    ])
    res.json({ ...result, facets, applied: query })
  } catch {
    res.status(500).json({ error: 'Failed to load catalogue' })
  }
})

catalogueRouter.get('/branches', async (req, res) => {
  try {
    const facets = await getCatalogueFacets()
    res.json({ items: facets.branches })
  } catch {
    res.status(500).json({ error: 'Failed to load branches' })
  }
})

catalogueRouter.get('/featured-products', async (req, res) => {
  try {
    const items = await getFeaturedProducts()
    res.json({ items })
  } catch {
    res.status(500).json({ error: 'Failed to load featured products' })
  }
})

catalogueRouter.get('/products/:id', async (req, res) => {
  try {
    const detail = await getProductDetail(req.params.id)
    if (!detail) return res.status(404).json({ error: 'Product not found' })
    return res.json(detail)
  } catch {
    return res.status(500).json({ error: 'Failed to load product' })
  }
})

catalogueRouter.get('/sitemap.xml', async (req, res) => {
  try {
    const xml = await buildSitemapXml()
    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
    return res.status(200).send(xml)
  } catch {
    return res.status(500).type('text/plain; charset=utf-8').send('Failed to generate sitemap')
  }
})
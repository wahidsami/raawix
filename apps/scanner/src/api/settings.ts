import express from 'express';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { getPrismaClient } from '../db/client.js';
import { z } from 'zod';
import { DEFAULT_SCANNER_SETTINGS, type TtsProviderType } from '../config/scanner-settings.js';
import { geminiTtsProvider, TtsProviderError, TTS_SAMPLE_SENTENCES } from '../services/tts-provider.js';

const router: express.Router = express.Router();

// Scanner settings schema (for PUT request)
const updateSettingsSchema = z.object({
  maxPages: z.number().int().min(1).max(500).optional(),
  maxDepth: z.number().int().min(1).max(20).optional(),
  maxRuntimeMs: z.number().int().min(60000).max(10800000).optional(), // 1 min to 3 hours (180 min) in ms
  ttsProvider: z.enum(['CURRENT', 'GEMINI']).optional(),
});

const testTtsSchema = z.object({
  provider: z.enum(['CURRENT', 'GEMINI']),
  locale: z.enum(['en', 'ar']).default('en'),
});

function buildSettingsResponse(settings: {
  id: string;
  maxPages: number;
  maxDepth: number;
  maxRuntimeMs: number;
  ttsProvider?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}) {
  const activeProvider: TtsProviderType = settings.ttsProvider === 'GEMINI' ? 'GEMINI' : 'CURRENT';
  return {
    ...settings,
    ttsProvider: activeProvider,
    ttsStatus: geminiTtsProvider.getStatus(activeProvider),
  };
}

// GET /api/settings - Get current scanner settings
router.get('/settings', requireAuth, async (_req, res) => {
  try {
    const prisma = await getPrismaClient();

    if (!prisma) {
      console.warn('[SETTINGS] Database not available, returning config defaults');
      return res.json(
        buildSettingsResponse({
          id: 'config-default',
          maxPages: DEFAULT_SCANNER_SETTINGS.maxPages,
          maxDepth: DEFAULT_SCANNER_SETTINGS.maxDepth,
          maxRuntimeMs: DEFAULT_SCANNER_SETTINGS.maxRuntimeMs,
          ttsProvider: DEFAULT_SCANNER_SETTINGS.ttsProvider,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      );
    }

    // Try to get scanner settings from database
    let settings;
    try {
      settings = await prisma.scannerSettings?.findFirst();
    } catch (dbError) {
      console.warn('[SETTINGS] scannerSettings model not available, returning config defaults:', dbError);
      return res.json(
        buildSettingsResponse({
          id: 'config-default',
          maxPages: DEFAULT_SCANNER_SETTINGS.maxPages,
          maxDepth: DEFAULT_SCANNER_SETTINGS.maxDepth,
          maxRuntimeMs: DEFAULT_SCANNER_SETTINGS.maxRuntimeMs,
          ttsProvider: DEFAULT_SCANNER_SETTINGS.ttsProvider,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      );
    }

    if (!settings) {
      // Try to create default settings
      try {
        settings = await prisma.scannerSettings.create({
          data: {
            maxPages: DEFAULT_SCANNER_SETTINGS.maxPages,
            maxDepth: DEFAULT_SCANNER_SETTINGS.maxDepth,
            maxRuntimeMs: DEFAULT_SCANNER_SETTINGS.maxRuntimeMs,
            ttsProvider: DEFAULT_SCANNER_SETTINGS.ttsProvider,
          },
        });
      } catch (createError) {
        console.warn('[SETTINGS] Failed to create settings in DB, returning config defaults:', createError);
        return res.json(
          buildSettingsResponse({
            id: 'config-default',
            maxPages: DEFAULT_SCANNER_SETTINGS.maxPages,
            maxDepth: DEFAULT_SCANNER_SETTINGS.maxDepth,
            maxRuntimeMs: DEFAULT_SCANNER_SETTINGS.maxRuntimeMs,
            ttsProvider: DEFAULT_SCANNER_SETTINGS.ttsProvider,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        );
      }
    }

    res.json(buildSettingsResponse(settings));
  } catch (error) {
    console.error('[SETTINGS] Failed to fetch settings:', error);
    // Return config defaults as last resort
    res.json(
      buildSettingsResponse({
        id: 'config-default',
        maxPages: DEFAULT_SCANNER_SETTINGS.maxPages,
        maxDepth: DEFAULT_SCANNER_SETTINGS.maxDepth,
        maxRuntimeMs: DEFAULT_SCANNER_SETTINGS.maxRuntimeMs,
        ttsProvider: DEFAULT_SCANNER_SETTINGS.ttsProvider,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
  }
});

// PUT /api/settings - Update scanner settings
router.put('/settings', requireAuth, async (req, res) => {
  try {
    // Validate request body
    const validated = updateSettingsSchema.parse(req.body);

    if (validated.ttsProvider !== undefined) {
      if ((req as any).user?.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required to change voice provider' });
      }
      if (validated.ttsProvider === 'GEMINI' && !geminiTtsProvider.isConfigured()) {
        return res.status(400).json({
          error: 'GEMINI_TTS_API_KEY is not configured on the server.',
        });
      }
    }

    const prisma = await getPrismaClient();

    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    // Get existing settings or create if doesn't exist
    let settings = await prisma.scannerSettings.findFirst();

    if (settings) {
      // Update existing settings
      settings = await prisma.scannerSettings.update({
        where: { id: settings.id },
        data: validated,
      });
    } else {
      // Create new settings
      settings = await prisma.scannerSettings.create({
        data: {
          maxPages: validated.maxPages ?? 500,
          maxDepth: validated.maxDepth ?? 10,
          maxRuntimeMs: validated.maxRuntimeMs ?? 10800000, // 3 hours
          ttsProvider: validated.ttsProvider ?? 'CURRENT',
        },
      });
    }

    res.json(buildSettingsResponse(settings));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        error: 'Validation failed',
        details: error.errors
      });
    }
    console.error('[SETTINGS] Failed to update settings:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update settings',
    });
  }
});

// POST /api/settings/tts-test - Admin test voice synthesis with predefined EN/AR sample sentences
router.post('/settings/tts-test', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { provider, locale } = testTtsSchema.parse(req.body);
    const sampleText = TTS_SAMPLE_SENTENCES[locale];

    if (provider === 'CURRENT') {
      return res.json({
        mode: 'browser_speech_synthesis',
        provider: 'CURRENT',
        locale,
        sampleText,
      });
    }

    const result = await geminiTtsProvider.synthesize({ text: sampleText, locale });
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', result.audioBuffer.length.toString());
    res.setHeader('Cache-Control', 'no-store');
    return res.send(result.audioBuffer);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    if (error instanceof TtsProviderError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[SETTINGS] Voice test failed');
    return res.status(500).json({ error: 'Failed to test voice synthesis' });
  }
});

export default router;

import { describe, it, expect, vi } from 'vitest';
import {
  validateOnTheFlyScanInput,
  validateEntityPropertyScanInput,
  doesSeedUrlMatchPropertyDomain,
  ScanContextValidationError,
} from './scan-context.js';
import { ReportGenerator } from '../runner/report-generator.js';
import { assistiveMapRepository } from '../db/assistive-map-repository.js';

describe('BASIR-SCAN-CONTEXT-SEPARATION-01: Context Validation & AssistiveMap Gate', () => {
  const ent1 = '11111111-1111-4111-8111-111111111111';
  const ent2 = '22222222-2222-4222-8222-222222222222';
  const prop1 = '33333333-3333-4333-8333-333333333333';

  it('validateOnTheFlyScanInput accepts empty entity/property and rejects entityId or propertyId', () => {
    expect(validateOnTheFlyScanInput({ seedUrl: 'https://bad-demo.unifinitylab.com/' })).toEqual({
      scanContext: 'ON_THE_FLY',
      entityId: undefined,
      propertyId: undefined,
    });

    expect(() =>
      validateOnTheFlyScanInput({ seedUrl: 'https://example.com', entityId: ent1 })
    ).toThrow(ScanContextValidationError);

    expect(() =>
      validateOnTheFlyScanInput({ seedUrl: 'https://example.com', propertyId: prop1 })
    ).toThrow(ScanContextValidationError);
  });

  it('validateEntityPropertyScanInput authorizes matching entity, property, and domain', async () => {
    const prisma = {
      entity: { findUnique: vi.fn().mockResolvedValue({ id: ent1, code: 'RAAWI-4KCPUS' }) },
      property: {
        findUnique: vi.fn().mockResolvedValue({
          id: prop1,
          entityId: ent1,
          domain: 'bad-demo.unifinitylab.com',
        }),
      },
    };

    const res = await validateEntityPropertyScanInput({
      prisma,
      entityId: ent1,
      propertyId: prop1,
      seedUrl: 'https://www.bad-demo.unifinitylab.com/page',
    });

    expect(res).toEqual({
      scanContext: 'ENTITY_PROPERTY',
      entityId: ent1,
      propertyId: prop1,
      propertyDomain: 'bad-demo.unifinitylab.com',
    });
  });

  it('validateEntityPropertyScanInput rejects property/entity ownership mismatch (403)', async () => {
    const prisma = {
      entity: { findUnique: vi.fn().mockResolvedValue({ id: ent1, code: 'ENT1' }) },
      property: {
        findUnique: vi.fn().mockResolvedValue({
          id: prop1,
          entityId: ent2, // belongs to ent2!
          domain: 'shared.example.com',
        }),
      },
    };

    await expect(
      validateEntityPropertyScanInput({
        prisma,
        entityId: ent1,
        propertyId: prop1,
        seedUrl: 'https://shared.example.com/',
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('validateEntityPropertyScanInput rejects URL/domain mismatch (400)', async () => {
    const prisma = {
      entity: { findUnique: vi.fn().mockResolvedValue({ id: ent1, code: 'ENT1' }) },
      property: {
        findUnique: vi.fn().mockResolvedValue({
          id: prop1,
          entityId: ent1,
          domain: 'registered.example.com',
        }),
      },
    };

    await expect(
      validateEntityPropertyScanInput({
        prisma,
        entityId: ent1,
        propertyId: prop1,
        seedUrl: 'https://other-site.example.com/',
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(doesSeedUrlMatchPropertyDomain('https://registered.example.com/', 'registered.example.com')).toBe(true);
    expect(doesSeedUrlMatchPropertyDomain('https://sub.registered.example.com/', 'registered.example.com')).toBe(false);
  });

  it('ReportGenerator centralized gate blocks AssistiveMap persistence for ON_THE_FLY scans', async () => {
    const siteSpy = vi.spyOn(assistiveMapRepository, 'getOrCreateSiteForProperty');
    const legacySiteSpy = vi.spyOn(assistiveMapRepository, 'getOrCreateSite');
    const pvSpy = vi.spyOn(assistiveMapRepository, 'getOrCreatePageVersion');
    const mapSpy = vi.spyOn(assistiveMapRepository, 'upsertAssistiveMap');

    const generator = new ReportGenerator('./output');
    await (generator as any).generateAssistiveMapForPage(
      {
        pageNumber: 1,
        url: 'https://bad-demo.unifinitylab.com/',
        canonicalUrl: 'https://bad-demo.unifinitylab.com/',
        pageFingerprint: { title: 'Bad', firstHeading: 'H1', mainTextHash: '123' },
      },
      [],
      'scan_onthefly_1',
      'https://bad-demo.unifinitylab.com/',
      { scanContext: 'ON_THE_FLY', entityId: null, propertyId: null }
    );

    expect(siteSpy).not.toHaveBeenCalled();
    expect(legacySiteSpy).not.toHaveBeenCalled();
    expect(pvSpy).not.toHaveBeenCalled();
    expect(mapSpy).not.toHaveBeenCalled();

    siteSpy.mockRestore();
    legacySiteSpy.mockRestore();
    pvSpy.mockRestore();
    mapSpy.mockRestore();
  });
});

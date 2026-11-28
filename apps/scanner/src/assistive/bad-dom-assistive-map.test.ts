import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { FormAssistExtractor } from './form-assist-extractor.js';
import { AssistiveMapGenerator } from './assistive-map-generator.js';
import type { PageArtifact } from '@raawi-x/core';

const BAD_DOM_SAMPLE_HTML = `
<!DOCTYPE html>
<html lang="en">
<head><title>Bad DOM Demo</title></head>
<body>
  <div class="page-container">
    <div class="hero-section">
      <h4>Empowering Citizens Through Digital Accessibility</h4>
      <div class="hero-media">
        <img id="fix-hero-img" src="/hero-service.png" width="720" height="360" />
      </div>
    </div>

    <div id="services-block">
      <h3>Public Citizen Programs</h3>
      <div class="services-grid">
        <div class="service-card"><h6>Housing Subsidy Grant</h6><a href="#apply-housing">Details</a></div>
        <div class="service-card"><h6>Healthcare Mobility Assistance</h6><a href="#apply-health">Details</a></div>
        <div class="service-card"><h6>Assistive Technology Fund</h6><a href="#apply-tech">Details</a></div>
      </div>
    </div>

    <!-- Form Section: Nested inside page-container and form-container -->
    <div id="assistance-block" class="form-container">
      <h5>Request Citizen Assistance</h5>
      <p class="form-desc">Complete this secure form to request accessibility support. Notice the unassociated field names below.</p>

      <form id="assistance-form-bad" novalidate onsubmit="return false;">
        <div class="form-group">
          <span class="fake-label">Full Legal Name *</span>
          <input type="text" id="bad-name-input" name="fullName" class="form-control" value="Sara Al-Mansoor" />
        </div>

        <div class="form-group">
          <span class="fake-label">Email Address *</span>
          <input type="email" id="bad-email-input" name="email" class="form-control" value="sara.invalid-email" />
          <div style="color: #b91c1c;">Please enter a valid email address.</div>
        </div>

        <div class="form-group">
          <span class="fake-label">Select Service Program *</span>
          <select id="bad-program-select" name="program" class="form-control">
            <option value="">-- Choose an assistance track --</option>
            <option value="housing" selected>Housing Subsidy Grant</option>
            <option value="mobility">Healthcare Mobility Assistance</option>
            <option value="tech">Assistive Technology Fund</option>
          </select>
        </div>

        <div style="margin-bottom: 24px;">
          <input type="checkbox" id="bad-consent" name="consent" checked />
          <span>I confirm that the information provided is accurate.</span>
        </div>

        <div class="btn" id="fake-btn-submit">Submit Assistance Request</div>
      </form>
    </div>
  </div>
</body>
</html>
`;

describe('Mission 05.10-B: Bad DOM AssistiveMap & FormAssistExtractor Verification', () => {
  it('deduplicates nested containers and extracts exactly 1 form plan for Bad DOM', async () => {
    const dom = new JSDOM(BAD_DOM_SAMPLE_HTML);
    const document = dom.window.document;
    const extractor = new FormAssistExtractor('test-scan-bad-dom');

    const artifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://bad-demo.unifinitylab.com/',
      html: BAD_DOM_SAMPLE_HTML,
      htmlPath: '/dummy/bad.html',
    };

    const forms = await extractor.extractForms(document, [], artifact);

    // Must NOT extract 3 duplicate plans for page-container, assistance-block, and assistance-form-bad
    expect(forms.length).toBe(1);
    const form = forms[0];
    expect(form.formId).toBe('form_assistance-form-bad');
    expect(form.fields.length).toBe(4);

    // Verify #bad-name-input
    const nameField = form.fields.find(f => f.selector === '#bad-name-input');
    expect(nameField).toBeDefined();
    expect(nameField?.candidateLabel).toBe('Full Legal Name');
    expect(nameField?.label.en).toBe('Full Legal Name');
    expect(nameField?.required).toBe(false); // strictly DOM required is false
    expect(nameField?.inferredRequired).toBe(true); // visual asterisk detected
    expect(nameField?.remediationEligible).toBe(true);

    // Verify #bad-email-input
    const emailField = form.fields.find(f => f.selector === '#bad-email-input');
    expect(emailField).toBeDefined();
    expect(emailField?.candidateLabel).toBe('Email Address');
    expect(emailField?.label.en).toBe('Email Address');
    expect(emailField?.required).toBe(false);
    expect(emailField?.inferredRequired).toBe(true);
    expect(emailField?.remediationEligible).toBe(true);

    // Verify #bad-program-select
    const selectField = form.fields.find(f => f.selector === '#bad-program-select');
    expect(selectField).toBeDefined();
    expect(selectField?.candidateLabel).toBe('Select Service Program');
    expect(selectField?.label.en).toBe('Select Service Program');
    expect(selectField?.required).toBe(false);
    expect(selectField?.inferredRequired).toBe(true);
    expect(selectField?.remediationEligible).toBe(true);

    // Verify #bad-consent (next sibling label extraction)
    const consentField = form.fields.find(f => f.selector === '#bad-consent');
    expect(consentField).toBeDefined();
    expect(consentField?.candidateLabel).toBe('I confirm that the information provided is accurate.');
    expect(consentField?.label.en).toBe('I confirm that the information provided is accurate.');
    expect(consentField?.remediationEligible).toBe(true);
  });

  it('bridges form field candidate labels into AssistiveMap.labelOverrides with high confidence', async () => {
    const generator = new AssistiveMapGenerator('test-scan-bridge');
    const artifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://bad-demo.unifinitylab.com/',
      html: BAD_DOM_SAMPLE_HTML,
      htmlPath: '/dummy/bad.html',
    };

    const { map } = await generator.generateAssistiveMap(artifact, []);

    // Assert that labelOverrides contains all 4 form fields
    expect(map.labelOverrides['#bad-name-input']).toBeDefined();
    expect(map.labelOverrides['#bad-name-input'].label).toBe('Full Legal Name');
    expect(map.labelOverrides['#bad-name-input'].confidence).toBe('high');
    expect(map.labelOverrides['#bad-name-input'].source).toBe('dom');

    expect(map.labelOverrides['#bad-email-input']).toBeDefined();
    expect(map.labelOverrides['#bad-email-input'].label).toBe('Email Address');
    expect(map.labelOverrides['#bad-email-input'].confidence).toBe('high');

    expect(map.labelOverrides['#bad-program-select']).toBeDefined();
    expect(map.labelOverrides['#bad-program-select'].label).toBe('Select Service Program');
    expect(map.labelOverrides['#bad-program-select'].confidence).toBe('high');

    expect(map.labelOverrides['#bad-consent']).toBeDefined();
    expect(map.labelOverrides['#bad-consent'].label).toBe('I confirm that the information provided is accurate.');
    expect(map.labelOverrides['#bad-consent'].confidence).toBe('high');

    // Telemetry check
    expect(map.providerTelemetry?.labelOverridesAttempted).toBeGreaterThanOrEqual(4);
    expect(map.providerTelemetry?.labelOverridesSucceeded).toBeGreaterThanOrEqual(4);
  });
});

import fs from 'fs';
import path from 'path';
import handlebars from 'handlebars';
import { logger } from '../config/logger';

const templatesCache: Map<string, handlebars.TemplateDelegate> = new Map();

export const TemplateService = {
  /**
   * Render an email Handlebars template by templateId (e.g. 'welcome', 'password-reset')
   */
  renderEmailTemplate(templateId: string, variables: Record<string, any> = {}): string {
    const cacheKey = `email:${templateId}`;
    let template = templatesCache.get(cacheKey);

    if (!template) {
      const templatePath = path.resolve(__dirname, `../templates/email/${templateId}.hbs`);
      if (!fs.existsSync(templatePath)) {
        logger.error({ templateId, templatePath }, 'Email template not found');
        throw new Error(`Email template "${templateId}" not found at ${templatePath}`);
      }

      const source = fs.readFileSync(templatePath, 'utf8');
      template = handlebars.compile(source);
      templatesCache.set(cacheKey, template);
    }

    return template({
      appName: 'Job Queue System',
      year: new Date().getFullYear(),
      ...variables,
    });
  },

  /**
   * Render a PDF Handlebars template by templateName (e.g. 'invoice', 'report', 'certificate')
   */
  renderPdfTemplate(templateName: string, data: Record<string, any> = {}): string {
    const cacheKey = `pdf:${templateName}`;
    let template = templatesCache.get(cacheKey);

    if (!template) {
      const templatePath = path.resolve(__dirname, `../templates/pdf/${templateName}.hbs`);
      if (!fs.existsSync(templatePath)) {
        logger.error({ templateName, templatePath }, 'PDF template not found');
        throw new Error(`PDF template "${templateName}" not found at ${templatePath}`);
      }

      const source = fs.readFileSync(templatePath, 'utf8');
      template = handlebars.compile(source);
      templatesCache.set(cacheKey, template);
    }

    return template({
      date: new Date().toLocaleDateString(),
      year: new Date().getFullYear(),
      ...data,
    });
  },
};

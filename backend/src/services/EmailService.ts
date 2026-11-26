// backend/src/services/EmailService.ts
import nodemailer, { Transporter } from 'nodemailer';

export interface SendMailOptions {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: Array<{
    filename: string;
    path?: string;
    content?: Buffer | string;
    contentType?: string;
  }>;
}

export class EmailService {
  private static transporter: Transporter | null = null;

  private static getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.ingmayracastillo.com',
        port: Number(process.env.SMTP_PORT) || 465,
        secure: process.env.SMTP_SECURE === 'true' || true,
        auth: {
          user: process.env.SMTP_USER || 'email@ingmayracastillo.com',
          pass: process.env.SMTP_PASS || 'ebQj1m-8gmokr-dugtnk',
        },
        tls: {
          rejectUnauthorized: false, // Soporte para certificados SSL de hosting
        },
      });
    }
    return this.transporter;
  }

  /**
   * Envía un correo electrónico estándar con diseño profesional del Estudio Contable
   */
  public static async sendEmail(options: SendMailOptions): Promise<{ success: boolean; messageId?: string; error?: string }> {
    try {
      const from = process.env.SMTP_FROM || '"Ing. Mayra Castillo - Estudio Contable" <email@ingmayracastillo.com>';
      const transporter = this.getTransporter();

      const result = await transporter.sendMail({
        from,
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: options.html,
        attachments: options.attachments,
      });

      console.log(`📧 [EmailService] Correo enviado a ${options.to} (ID: ${result.messageId})`);
      return { success: true, messageId: result.messageId };
    } catch (error: any) {
      console.error(`❌ [EmailService] Error enviando correo a ${options.to}:`, error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Plantilla HTML institucional para entrega de documentos o declaraciones
   */
  public static getDocumentDeliveryHtml(params: {
    clientName: string;
    documentTitle: string;
    notes?: string;
  }): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8fafc; margin: 0; padding: 20px; color: #1e293b; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
          .header { background: #0f172a; color: #ffffff; padding: 24px; text-align: center; }
          .header h1 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: 0.5px; }
          .header p { margin: 4px 0 0; font-size: 13px; color: #94a3b8; }
          .content { padding: 28px 24px; }
          .badge { display: inline-block; background: #e0f2fe; color: #0369a1; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; margin-bottom: 16px; }
          .doc-box { background: #f1f5f9; border-left: 4px solid #0284c7; padding: 14px 16px; border-radius: 4px; margin: 20px 0; font-size: 14px; }
          .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 24px; text-align: center; font-size: 12px; color: #64748b; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>ESTUDIO CONTABLE Y ASESORÍA TRIBUTARIA</h1>
            <p>Ing. Mayra Castillo • Loja, Ecuador</p>
          </div>
          <div class="content">
            <span class="badge">Documento Oficial</span>
            <p>Estimado(a) <strong>${params.clientName}</strong>,</p>
            <p>Esperamos que se encuentre muy bien. Por medio del presente le remitimos la documentación tributaria correspondiente:</p>
            
            <div class="doc-box">
              <strong>📄 Documento adjunto:</strong> ${params.documentTitle}
              ${params.notes ? `<br><br><em>Nota adicional:</em> ${params.notes}` : ''}
            </div>

            <p>Si tiene alguna inquietud o necesita información adicional, recuerde que estamos a su disposición.</p>
            
            <p style="margin-top: 30px;">Atentamente,<br>
            <strong>Ing. Mayra Castillo</strong><br>
            <span style="font-size: 13px; color: #64748b;">Asesoría Contable, Tributaria y Societaria</span></p>
          </div>
          <div class="footer">
            Este es un correo institucional generado por el Estudio Contable Mayra Castillo.<br>
            Contacto: email@ingmayracastillo.com
          </div>
        </div>
      </body>
      </html>
    `;
  }
}

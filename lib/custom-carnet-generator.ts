import jsPDF from "jspdf";
import { CertificateParticipant, CarnetGeneration } from "@/types";
import { CarnetCoordinateConfig } from "./custom-coordinate-types";

const _browserCarnetCache = new Map<string, string>();

export class CustomCarnetGenerator {
  private pageWidth = 86;
  private pageHeight = 54;
  private coords: CarnetCoordinateConfig;

  constructor(coords: CarnetCoordinateConfig) {
    this.coords = coords;
  }

  private createPdfInstance(): jsPDF {
    return new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: [86, 54],
      compress: true,
    });
  }

  async generateCarnet(request: {
    participant: CertificateParticipant;
    carnetData: CarnetGeneration;
    templateImage: string;
    isPreview?: boolean;
    qrDataURL?: string;
  }): Promise<Blob> {
    const { participant, carnetData, templateImage, isPreview = false, qrDataURL } = request;
    const pdf = this.createPdfInstance();

    try {
      await this.addPngBackground(pdf, templateImage);
      await this.addParticipantInfo(pdf, participant);
      await this.addCourseInfo(pdf, carnetData);
      await this.addDates(pdf, carnetData);
      await this.addControlNumber(pdf, carnetData);

      if (qrDataURL) {
        await this.addQRCode(pdf, qrDataURL);
      }

      if (isPreview) {
        this.addPreviewWatermark(pdf);
      }

      return pdf.output("blob");
    } catch (error) {
      throw new Error(
        `Failed to generate custom carnet: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  private async addPngBackground(pdf: jsPDF, templatePath: string): Promise<void> {
    try {
      if (!templatePath) {
        this.addBackgroundDesign(pdf);
        return;
      }

      if (typeof window === "undefined") {
        // Server environment - read the template from disk (bundled defaults)
        // or from Supabase Storage (templates uploaded at runtime)
        const { loadTemplateImage } = await import("./template-storage.server");
        const imageBuffer = await loadTemplateImage(templatePath);
        if (imageBuffer) {
          const base64 = imageBuffer.toString("base64");
          const lowerPath = templatePath.toLowerCase();
          const format = lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg") ? "JPEG" : "PNG";
          pdf.addImage(base64, format, 0, 0, this.pageWidth, this.pageHeight, undefined, "FAST");
          return;
        }
        this.addBackgroundDesign(pdf);
        return;
      }

      if (templatePath.startsWith("data:")) {
        const format = templatePath.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
        try {
          pdf.addImage(templatePath, format, 0, 0, this.pageWidth, this.pageHeight, undefined, "FAST");
        } catch (e) {
          console.error("Failed to add carnet template data URL to PDF:", e);
          this.addBackgroundDesign(pdf);
        }
        return;
      }

      if (_browserCarnetCache.has(templatePath)) {
        const cachedDataUrl = _browserCarnetCache.get(templatePath)!;
        const format = cachedDataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
        pdf.addImage(cachedDataUrl, format, 0, 0, this.pageWidth, this.pageHeight, undefined, "FAST");
        return;
      }

      return new Promise(async (resolve) => {
        try {
          const response = await fetch(templatePath);
          if (!response.ok) {
            this.addBackgroundDesign(pdf);
            resolve();
            return;
          }
          const blob = await response.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            const originalDataUrl = reader.result as string;
            const img = new Image();
            img.onload = () => {
              try {
                const canvas = document.createElement("canvas");
                canvas.width = img.naturalWidth || 1;
                canvas.height = img.naturalHeight || 1;
                const ctx = canvas.getContext("2d");
                const dataUrl = ctx
                  ? (ctx.drawImage(img, 0, 0), canvas.toDataURL("image/png"))
                  : originalDataUrl;
                _browserCarnetCache.set(templatePath, dataUrl);
                pdf.addImage(dataUrl, "PNG", 0, 0, this.pageWidth, this.pageHeight, undefined, "FAST");
              } catch (e) {
                console.error("Failed to add carnet template to PDF:", e);
                this.addBackgroundDesign(pdf);
              }
              resolve();
            };
            img.onerror = () => {
              this.addBackgroundDesign(pdf);
              resolve();
            };
            img.src = originalDataUrl;
          };
          reader.onerror = () => {
            this.addBackgroundDesign(pdf);
            resolve();
          };
          reader.readAsDataURL(blob);
        } catch (error) {
          console.error("Failed to load carnet template:", error);
          this.addBackgroundDesign(pdf);
          resolve();
        }
      });
    } catch (error) {
      this.addBackgroundDesign(pdf);
    }
  }

  private addBackgroundDesign(pdf: jsPDF): void {
    pdf.setFillColor(250, 250, 250);
    pdf.rect(0, 0, this.pageWidth, this.pageHeight, "F");
    pdf.setDrawColor(100, 100, 100);
    pdf.rect(2, 2, this.pageWidth - 4, this.pageHeight - 4);
    pdf.setFontSize(8);
    pdf.setFont("helvetica", "bold");
    pdf.text("CARNET", 43, 10, { align: "center" });
  }

  private async addParticipantInfo(pdf: jsPDF, participant: CertificateParticipant): Promise<void> {
    const c = this.coords;
    pdf.setFontSize(c.participantName.fontSize);
    pdf.setFont("helvetica", "bold");
    const upperCaseName = participant.name.toUpperCase();
    pdf.text(`Nombre: ${upperCaseName}`, c.participantName.x, c.participantName.y, {
      maxWidth: 60,
    });

    pdf.setFontSize(c.participantId.fontSize);
    pdf.setFont("helvetica", "bold");
    const rawId = (participant.idNumber || "").trim();
    const hasEPrefix = /^[eE][\s\-:]*/.test(rawId);
    const cleanId = rawId.replace(/^[veVE][\s\-:]*/i, "").trim();
    const idPrefix =
      hasEPrefix ||
      participant.nationality === "extranjero" ||
      participant.idType?.toUpperCase().startsWith("E") ||
      participant.idType?.toLowerCase() === "extranjero"
        ? "E-"
        : "V-";
    const finalId = cleanId ? `${idPrefix}${cleanId}` : `${idPrefix}${rawId}`;
    pdf.text(`Cédula: ${finalId}`, c.participantId.x, c.participantId.y);
  }

  private async addCourseInfo(pdf: jsPDF, carnetData: CarnetGeneration): Promise<void> {
    const c = this.coords;
    pdf.setFontSize(c.courseTitle.fontSize);
    pdf.setFont("helvetica", "bold");
    const title = carnetData.titulo_curso.toUpperCase();
    const titleLines = pdf.splitTextToSize(title, c.courseTitle.maxWidth);
    const courseY = titleLines.length === 1 ? c.courseTitle.y : c.courseTitle.y - 4;
    pdf.text(titleLines, c.courseTitle.x, courseY, {
      align: "center",
      maxWidth: c.courseTitle.maxWidth,
    });

    const subtitle = carnetData.subtitulo_curso || (carnetData as any).certificate_subtitle;
    if (subtitle) {
      pdf.setFontSize(c.subtitle.fontSize);
      pdf.setFont("helvetica", "normal");
      const lineHeight = 3.2;
      const titleTotalHeight = (titleLines.length - 1) * lineHeight;
      const subtitleY = courseY + titleTotalHeight + 4;
      pdf.text(`${subtitle}`, c.subtitle.x, subtitleY, {
        align: "center",
        maxWidth: c.subtitle.maxWidth,
      });
    }
  }

  private safeFormatDate(rawDate?: string | null): string {
    if (!rawDate) return "";
    try {
      const cleanDate = rawDate.split("T")[0];
      const [year, month, day] = cleanDate.split("-");
      if (year && month && day) {
        return `${day.padStart(2, "0")}/${month.padStart(2, "0")}/${year}`;
      }
      const d = new Date(rawDate);
      return isNaN(d.getTime()) ? rawDate : d.toLocaleDateString("es-VE");
    } catch {
      return rawDate;
    }
  }

  private async addDates(pdf: jsPDF, carnetData: CarnetGeneration): Promise<void> {
    const c = this.coords;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(c.emissionDate.fontSize || 8);
    const emissionDate = this.safeFormatDate(carnetData.fecha_emision);
    pdf.text("Emisión: ", c.emissionDate.x, c.emissionDate.y);
    pdf.text(emissionDate, c.emissionDate.x + 13, c.emissionDate.y);

    if (carnetData.fecha_vencimiento) {
      pdf.setFontSize(c.expirationDate.fontSize || 8);
      const expirationDate = this.safeFormatDate(carnetData.fecha_vencimiento);
      pdf.setTextColor(255, 0, 0);
      pdf.text("Vencimiento: ", c.expirationDate.x, c.expirationDate.y);
      pdf.setTextColor(0, 0, 0);
      pdf.text(expirationDate, c.expirationDate.x + 19, c.expirationDate.y);
    }
  }

  private async addControlNumber(pdf: jsPDF, carnetData: CarnetGeneration): Promise<void> {
    const c = this.coords;
    if (carnetData.nro_control) {
      pdf.setFontSize(c.controlNumber.fontSize || 6);
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(255, 0, 0);
      pdf.text("N°: ", c.controlNumber.x, c.controlNumber.y);
      pdf.setTextColor(0, 0, 0);
      pdf.text(`${carnetData.nro_control}`, c.controlNumber.x + 3.5, c.controlNumber.y);
    }
  }

  private async addQRCode(pdf: jsPDF, qrDataURL?: string): Promise<void> {
    try {
      if (!qrDataURL) return;
      const q = this.coords.qr || { x: 64.5, y: 15, size: 17.5 };
      pdf.addImage(qrDataURL, "PNG", q.x, q.y, q.size, q.size);
    } catch (error) {
      console.error("Failed to add QR code to custom carnet:", error);
    }
  }

  private addPreviewWatermark(pdf: jsPDF): void {
    pdf.setFontSize(20);
    pdf.setTextColor(200, 200, 200);
    pdf.setFont("helvetica", "bold");
    pdf.saveGraphicsState();
    pdf.setGState(pdf.GState({ opacity: 0.3 }));
    pdf.text("PREVIEW", this.pageWidth / 2, this.pageHeight / 2, {
      align: "center",
      angle: 45,
    });
    pdf.restoreGraphicsState();
    pdf.setTextColor(0, 0, 0);
  }

  async previewCarnet(request: {
    participant: CertificateParticipant;
    carnetData: CarnetGeneration;
    templateImage: string;
    qrDataURL?: string;
  }): Promise<string> {
    const blob = await this.generateCarnet({ ...request, isPreview: true });
    return URL.createObjectURL(blob);
  }
}

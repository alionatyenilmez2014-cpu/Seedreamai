import { GoogleGenAI, Modality, Type } from "@google/genai";
import { ImageGenerationParams } from "../types";

const apiKey = process.env.GEMINI_API_KEY || "";
const genAI = new GoogleGenAI({ apiKey });

export const chatWithGemini = async (message: string, history: any[] = [], attachments: any[] = []) => {
  const model = "gemini-3.1-pro-preview";
  const chat = genAI.chats.create({
    model,
    config: {
      tools: [
        { googleSearch: {} },
        {
          functionDeclarations: [
            {
              name: "generate_image",
              description: "Generate an image based on a text prompt and optional style.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  prompt: { type: Type.STRING, description: "The description of the image to generate." },
                  style: { 
                    type: Type.STRING, 
                    description: "The style of the image.",
                    enum: ['realistic', 'cartoon', 'abstract', 'anime', 'impressionist', 'none']
                  }
                },
                required: ["prompt"]
              }
            },
            {
              name: "generate_document",
              description: "Generate a document (PDF, DOCX, or PPTX) based on provided content.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  type: { 
                    type: Type.STRING, 
                    description: "The type of document to generate.",
                    enum: ['pdf', 'docx', 'pptx']
                  },
                  title: { type: Type.STRING, description: "The title of the document." },
                  content: { type: Type.STRING, description: "The main content or summary to include in the document." },
                  sections: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        heading: { type: Type.STRING },
                        body: { type: Type.STRING }
                      }
                    },
                    description: "Detailed sections for the document."
                  }
                },
                required: ["type", "title", "content"]
              }
            }
          ]
        }
      ],
      systemInstruction: "You are Seedream 5.0 Lite, a highly capable AI assistant. You can chat, generate images, and generate documents (PDF, DOCX, PPTX). \n\nWhen a user uploads files (images, videos, PDFs), you can analyze them. For videos, you can provide summaries or even write subtitles/transcripts if requested. \n\nWhen a user asks to create a document, use the 'generate_document' tool. Provide a clear title, a summary content, and optional detailed sections. \n\nIf they don't specify a style for an image, default to 'realistic'. Always confirm what you are doing in the text response.",
    },
    history: history,
  });

  const parts: any[] = [{ text: message }];
  
  if (attachments && attachments.length > 0) {
    attachments.forEach(file => {
      parts.push({
        inlineData: {
          mimeType: file.type,
          data: file.data.split(',')[1] // Remove data:mime/type;base64,
        }
      });
    });
  }

  const response = await chat.sendMessage({ message: parts });
  return {
    text: response.text,
    groundingMetadata: response.candidates?.[0]?.groundingMetadata,
    functionCalls: response.functionCalls,
  };
};

export const generateImage = async (params: ImageGenerationParams) => {
  const { prompt, style = 'realistic', referenceImage } = params;
  
  const stylePrompts: Record<string, string> = {
    realistic: "Highly realistic, photographic style, 8k resolution, detailed textures.",
    cartoon: "Cartoon style, vibrant colors, clean lines, expressive characters.",
    abstract: "Abstract art style, non-representational, focus on form and color.",
    anime: "Anime style, high quality, cel-shaded, Japanese animation aesthetic.",
    impressionist: "Impressionist painting style, visible brushstrokes, emphasis on light and movement.",
    none: ""
  };

  const selectedStyle = stylePrompts[style] || stylePrompts['realistic'];
  const fullPrompt = `${style !== 'none' ? selectedStyle + " " : ""}${prompt}`;
  
  const model = "gemini-2.5-flash-image";
  const contents: any = {
    parts: [{ text: fullPrompt }]
  };

  if (referenceImage) {
    contents.parts.unshift({
      inlineData: {
        data: referenceImage.split(',')[1],
        mimeType: "image/png"
      }
    });
  }

  const response = await genAI.models.generateContent({
    model,
    contents,
  });

  const imagePart = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
  if (imagePart?.inlineData) {
    return `data:image/png;base64,${imagePart.inlineData.data}`;
  }
  throw new Error("Failed to generate image");
};

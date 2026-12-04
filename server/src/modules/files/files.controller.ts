import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { UploadFileDto } from './dto/upload-file.dto.js';
import {
  MAX_FILE_SIZE,
  type MaterialResponse,
  type UploadMaterialResult,
} from './files.types.js';
import { FilesService } from './files.service.js';

/** 实际路径：/api/files/... */
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post('upload')
  @RateLimit()
  @UseInterceptors(
    FileInterceptor('file', {
      // 不落盘：解析完就丢，简单版不需要临时文件管理
      storage: memoryStorage(),
      limits: { fileSize: MAX_FILE_SIZE, files: 1 },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadFileDto,
  ): Promise<UploadMaterialResult> {
    return this.filesService.upload(file, dto.sessionId);
  }

  @Get('material/:sessionId')
  getMaterial(@Param('sessionId') sessionId: string): Promise<MaterialResponse> {
    return this.filesService.getMaterial(sessionId);
  }

  @Delete('material/:sessionId')
  clear(@Param('sessionId') sessionId: string): Promise<{ sessionId: string }> {
    return this.filesService.clear(sessionId);
  }
}
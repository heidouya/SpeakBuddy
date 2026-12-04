import { Module } from '@nestjs/common';
import { SessionModule } from '../session/session.module.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

@Module({
  imports: [SessionModule],
  controllers: [FilesController],
  providers: [FilesService],
})
export class FilesModule {}
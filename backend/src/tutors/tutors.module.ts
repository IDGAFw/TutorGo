import { Module } from '@nestjs/common';
import { CatalogController, FavoritesController, TutorSelfController } from './tutors.controller';
import { TutorsService } from './tutors.service';

@Module({
  controllers: [CatalogController, TutorSelfController, FavoritesController],
  providers: [TutorsService],
  exports: [TutorsService],
})
export class TutorsModule {}

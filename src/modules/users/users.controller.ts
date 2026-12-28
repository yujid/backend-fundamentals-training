import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { userIdPattern } from '@/core/http/access-rule';
import { ApiError } from '@/core/http/api-error';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import { UserAction } from './decorators/user-action.decorator';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UserProfileDto } from './dto/user-profile.dto';
import { readPhoto } from './profile-photo';
import { ProfilePhotoService } from './services/profile-photo.service';
import { ProfileUpdateService } from './services/profile-update.service';
import { UsersService } from './services/users.service';

@ApiTags('Users')
@ApiParam({
  name: 'userId',
  schema: { type: 'string', pattern: userIdPattern.source },
})
@ApiErrors(400, 404, 429)
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly updates: ProfileUpdateService,
    private readonly photos: ProfilePhotoService,
  ) {}

  @Get(':userId')
  @UserAction('read', { foreign: 'read_any' })
  @ApiOkResponse({ type: UserProfileDto })
  profile(@Param('userId') id: string) {
    return this.users.profile(id);
  }

  @Patch(':userId')
  @ApiBody({
    type: UpdateProfileDto,
    description:
      'Send at least one field. Direct email and status changes always require users@update_any. Use null to clear displayName.',
  })
  @UserAction('update', { foreign: 'update_any' })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiErrors(409)
  update(@Param('userId') id: string, @Body() body: UpdateProfileDto) {
    return this.updates.update(id, body);
  }

  @Put(':userId/photo')
  @UserAction('update', { foreign: 'update_any' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'JPEG, PNG or WebP, up to 5 MiB, 64–4096 px per side.',
        },
      },
    },
  })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiErrors(409, 413, 415)
  async upload(@Param('userId') id: string, @Req() request: FastifyRequest) {
    return this.photos.upload(id, await readPhoto(request));
  }

  @Delete(':userId/photo')
  @HttpCode(204)
  @UserAction('update', { foreign: 'update_any' })
  @ApiNoContentResponse()
  @ApiErrors(409)
  clear(@Param('userId') id: string, @Req() request: FastifyRequest) {
    if (request.body !== undefined || request.isMultipart())
      throw new ApiError(400, 'invalid_request');

    return this.photos.clear(id);
  }

  @Get(':userId/photo')
  @UserAction('read', { foreign: 'read_any' })
  @ApiOkResponse({
    content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
    headers: {
      'X-Content-Type-Options': {
        schema: { type: 'string', example: 'nosniff' },
      },
      'Cache-Control': {
        schema: { type: 'string', example: 'private, max-age=300' },
      },
    },
  })
  async photo(
    @Param('userId') id: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const result = await this.users.photo(id);

    if (result.status !== 'found') {
      request.photoError =
        result.status === 'not_found'
          ? 'object_missing'
          : 'storage_unavailable';

      throw new ApiError(503, 'photo_unavailable');
    }

    return reply
      .type('image/webp')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=300')
      .send(result.stream);
  }
}

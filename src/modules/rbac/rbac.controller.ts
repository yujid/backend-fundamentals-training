import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Access,
  type AuthenticatedRequest,
} from '@/core/http/access.decorator';
import { ApiErrors } from '@/core/http/api-responses';
import { RbacAdminService } from './rbac-admin.service';
import {
  GrantDto,
  GrantResponse,
  PermissionDto,
  PermissionResponse,
  RoleDto,
  RoleResponse,
  UserRolesDto,
  UserRolesResponse,
} from './rbac.dto';
import { Grant, Permission, Role } from './rbac.entity';

function Manage(entity: 'role' | 'permission' | 'grant' | 'user') {
  return Access({ permission: 'rbac', action: 'manage', rbac: entity });
}

@ApiTags('RBAC')
@Controller('admin/rbac')
export class RbacController {
  constructor(private readonly admin: RbacAdminService) {}

  @Get('roles')
  @Manage('role')
  @ApiOkResponse({ type: [RoleResponse] })
  roles() {
    return this.admin.roles();
  }

  @Post('roles')
  @Manage('role')
  @ApiCreatedResponse({ type: RoleResponse })
  @ApiErrors(400, 409)
  createRole(@Req() request: AuthenticatedRequest, @Body() body: RoleDto) {
    return this.admin.saveRole(request, body);
  }

  @Put('roles/:roleId')
  @Manage('role')
  @ApiOkResponse({ type: RoleResponse })
  @ApiErrors(400, 404, 409)
  replaceRole(
    @Req() request: AuthenticatedRequest,
    @Param('roleId', ParseUUIDPipe) id: string,
    @Body() body: RoleDto,
  ) {
    return this.admin.saveRole(request, body, id);
  }

  @Delete('roles/:roleId')
  @Manage('role')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deleteRole(
    @Req() request: AuthenticatedRequest,
    @Param('roleId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Role, id);
  }

  @Get('permissions')
  @Manage('permission')
  @ApiOkResponse({ type: [PermissionResponse] })
  permissions() {
    return this.admin.permissions();
  }

  @Post('permissions')
  @Manage('permission')
  @ApiCreatedResponse({ type: PermissionResponse })
  @ApiErrors(400, 409)
  createPermission(
    @Req() request: AuthenticatedRequest,
    @Body() body: PermissionDto,
  ) {
    return this.admin.savePermission(request, body);
  }

  @Put('permissions/:permissionId')
  @Manage('permission')
  @ApiOkResponse({ type: PermissionResponse })
  @ApiErrors(400, 404, 409)
  replacePermission(
    @Req() request: AuthenticatedRequest,
    @Param('permissionId', ParseUUIDPipe) id: string,
    @Body() body: PermissionDto,
  ) {
    return this.admin.savePermission(request, body, id);
  }

  @Delete('permissions/:permissionId')
  @Manage('permission')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deletePermission(
    @Req() request: AuthenticatedRequest,
    @Param('permissionId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Permission, id);
  }

  @Get('grants')
  @Manage('grant')
  @ApiOkResponse({ type: [GrantResponse] })
  grants() {
    return this.admin.grants();
  }

  @Post('grants')
  @Manage('grant')
  @ApiCreatedResponse({ type: GrantResponse })
  @ApiErrors(400, 404, 409)
  createGrant(@Req() request: AuthenticatedRequest, @Body() body: GrantDto) {
    return this.admin.saveGrant(request, body);
  }

  @Put('grants/:grantId')
  @Manage('grant')
  @ApiOkResponse({ type: GrantResponse })
  @ApiErrors(400, 404, 409)
  replaceGrant(
    @Req() request: AuthenticatedRequest,
    @Param('grantId', ParseUUIDPipe) id: string,
    @Body() body: GrantDto,
  ) {
    return this.admin.saveGrant(request, body, id);
  }

  @Delete('grants/:grantId')
  @Manage('grant')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deleteGrant(
    @Req() request: AuthenticatedRequest,
    @Param('grantId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Grant, id);
  }

  @Get('users/:userId/roles')
  @Manage('user')
  @ApiOkResponse({ type: UserRolesResponse })
  @ApiErrors(400, 404)
  userRoles(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.admin.userRoles(userId);
  }

  @Put('users/:userId/roles')
  @Manage('user')
  @ApiOkResponse({ type: UserRolesResponse })
  @ApiErrors(400, 404, 409)
  replaceUserRoles(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UserRolesDto,
  ) {
    return this.admin.replaceUserRoles(request, userId, body.roleIds);
  }
}
